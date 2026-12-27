"""Measure the blue car in Flykit production's overhead gravel hairpin.

Source and limitations are in game/artifacts/gravel-study.md. Supply the original
854 x 480 WebM. All rates are per video second. No world scale is assumed.
"""
import argparse
import csv
import sys

import cv2 as cv
import numpy as np
from scipy.signal import savgol_filter


START, END, FPS = 1563, 1923, 50
TIMES = np.arange(START, END + 1) / FPS


def register(ref):
    """Track fixed features back to the first image, avoiding the dust plume."""
    mask = np.full_like(ref, 255)
    exclusion = [(85, 70), (190, 20), (850, 0), (854, 166),
                 (220, 171), (284, 336), (120, 287)]
    cv.fillPoly(mask, [np.int32(exclusion)], 0)
    pts = cv.goodFeaturesToTrack(ref, 500, .006, 16, mask=mask, blockSize=7).reshape(-1, 2)

    def transform(gray):
        track, ok, error = cv.calcOpticalFlowPyrLK(
            ref, gray, pts, None, winSize=(21, 21), maxLevel=2)
        keep = (ok[:, 0] > 0) & (error[:, 0] < 6)
        current, fixed = track[keep], pts[keep]
        sim, valid = cv.estimateAffinePartial2D(current, fixed, ransacReprojThreshold=1.5)
        affine, _ = cv.estimateAffine2D(current, fixed, ransacReprojThreshold=1.5)
        if sim is None or valid.sum() < 200 or affine is None:
            raise RuntimeError("Too few stable ground features")
        resid = current @ sim[:, :2].T + sim[:, 2] - fixed
        return sim, affine, valid.sum(), np.median(np.linalg.norm(resid, axis=1))

    return transform


def measure(image, sim, affine):
    """Use blue paint for position. Fit independent outline and edge directions."""
    b, g, r = cv.split(image.astype(np.float32))
    blue = b - .5 * g - .5 * r
    y, x = np.where(blue > 23)
    if not 170 < len(x) < 500 or max(np.ptp(x), np.ptp(y)) > 43:
        raise RuntimeError("Expected one compact blue car")
    xy = np.column_stack((x, y)).astype(float)
    weight = np.maximum(blue[y, x] - 37, 0)
    center = weight @ xy / weight.sum()
    delta = xy - center
    vals, axes = np.linalg.eigh(delta.T @ (weight[:, None] * delta) / weight.sum())
    axis = axes[:, 1]
    theta = np.arctan2(axis[1], -axis[0])

    # Modulo 90 degrees. Resolve the 4 possible box directions using the major axis.
    def nearest(angle):
        return angle + np.round((theta - angle) / (np.pi / 2)) * (np.pi / 2)

    angles = []
    for level in (23, 37, 70):
        points = xy[blue[y, x] > level].astype(np.float32)
        angles.append(nearest(-np.deg2rad(cv.minAreaRect(points)[2])))

    # An orthogonal pair of body edges gives the same fourth angular harmonic.
    # Measure edge gradients independently of the segmented outline.
    cx, cy = np.rint(center).astype(int)
    patch = (b - r)[cy-21:cy+22, cx-21:cx+22]
    patch = cv.GaussianBlur(patch, (3, 3), .65)
    grad = cv.Sobel(patch, cv.CV_32F, 1, 0) - 1j * cv.Sobel(patch, cv.CV_32F, 0, 1)
    dy, dx = np.indices(patch.shape) - 21
    u, v = axis
    inside = (np.abs(dx*u + dy*v) < 17) & (np.abs(dx*v - dy*u) < 10)
    harmonic = np.sum(inside * np.abs(grad) * np.exp(4j * np.angle(grad)))
    angles.extend([nearest(np.angle(harmonic) / 4), theta])
    rotation = np.arctan2(sim[1, 0], sim[0, 0])
    headings = np.rad2deg(np.array(angles) - rotation)
    positions = [sim @ np.r_[center, 1], affine @ np.r_[center, 1],
                 sim @ np.r_[xy.mean(axis=0), 1]]
    return positions, headings, np.sqrt(12 * vals[1])


def extract(path):
    cap = cv.VideoCapture(path)
    if abs(cap.get(cv.CAP_PROP_FPS) - FPS) > .01:
        raise ValueError("Expected original 50 fps video")
    cap.set(cv.CAP_PROP_POS_FRAMES, START - 1)
    centers, headings, sizes, quality, changes = [], [], [], [], []
    for i in range(START - 1, END + 2):
        ok, image = cap.read()
        if not ok or image.shape[:2] != (480, 854):
            raise ValueError("Expected original 854 x 480 video")
        gray = cv.cvtColor(image, cv.COLOR_BGR2GRAY)
        if i >= START:
            changes.append(cv.mean(cv.absdiff(gray, previous))[0])
        previous = gray
        if i == START:
            fit = register(gray)
        if START <= i <= END:
            sim, affine, count, residual = fit(gray)
            pos, directions, length = measure(image, sim, affine)
            centers.append(pos)
            headings.append(directions)
            sizes.append(length)
            quality.append([count, residual])
    cap.release()
    if min(changes[0], changes[-1]) < 20 or max(changes[1:-1]) >= 20:
        raise ValueError("Shot boundaries did not match the original")
    # The car is visually confirmed nose left at the start. In this coordinate
    # system screen left is 0 degrees, down is +90, and a left turn is positive.
    axes = np.unwrap(headings, axis=0, period=180)
    axes -= np.round(axes[0] / 180) * 180
    count, residual = np.array(quality).T
    print(f"{len(sizes)} frames, {int(min(count))}–{int(max(count))} ground inliers, "
          f"median registration residual {np.median(residual):.2f} px, "
          f"approximate body length {np.median(sizes):.0f} px", file=sys.stderr)
    return np.array(centers), axes


def curve(position, direction, width=25):
    def fit(values, derivative):
        return savgol_filter(values, width, 2, deriv=derivative, delta=1/FPS, axis=0)

    heading = fit(direction, 0)
    vx, vy = fit(position, 1).T
    course = np.rad2deg(np.arctan2(vy, -vx))
    return np.column_stack([heading, course, heading - course, fit(direction, 1)])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", help="Path to the original WebM")
    parser.add_argument("--csv", action="store_true", help="Emit all centered samples as CSV")
    args = parser.parse_args()
    cv.setNumThreads(2)
    positions, axes = extract(args.video)
    body = np.median(axes[:, :4], axis=1)
    main_curve = curve(positions[:, 0], body)
    common = slice(18, -18)
    checks = [curve(positions[:, 0], axis, width)[common]
              for axis in [body, *axes[:, :4].T] for width in (17, 25, 37)]
    peaks = np.array([c.max(axis=0) for c in checks])
    times = [TIMES[common][c[:, 2].argmax()] for c in checks]
    print(f"Outline/edge and window sensitivity. Peak lead {peaks[:, 2].min():.0f}–"
          f"{peaks[:, 2].max():.0f} deg at {min(times):.1f}–{max(times):.1f} s, "
          f"peak yaw {peaks[:, 3].min():.0f}–{peaks[:, 3].max():.0f} deg/s", file=sys.stderr)
    pca = curve(positions[:, 0], axes[:, 4])[common]
    print(f"Paint PCA check. Peak lead {max(pca[:, 2]):.0f} deg", file=sys.stderr)
    for name, pos in zip(("Full affine", "Binary centroid"), (positions[:, 1], positions[:, 2])):
        delta = np.abs(curve(pos, body) - main_curve)[common]
        print(f"{name} check. Maximum course change {delta[:, 1].max():.1f} deg", file=sys.stderr)
    output = csv.writer(sys.stdout, lineterminator="\n")
    output.writerow(["video_s", "body_deg", "course_deg", "body_minus_course_deg", "yaw_deg_per_video_s"])
    for i in range(12, len(TIMES) - 12):
        if args.csv or (i + START) % 10 == 0:
            output.writerow([f"{TIMES[i]:.2f}", *(f"{value:.1f}" for value in main_curve[i])])


if __name__ == "__main__":
    main()
