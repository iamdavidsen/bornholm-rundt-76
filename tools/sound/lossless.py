"""Rebuild or check the two driving FLACs from their public PCM16 fallbacks.

Run python3 tools/sound/lossless.py [--check] from game/ with FFmpeg on PATH.
The WAVs already include the final dither, quantization and loop guards.
"""
import argparse
from pathlib import Path
import subprocess
import tempfile
import wave


SOUND = Path(__file__).resolve().parents[2] / 'public' / 'sound'


def verify(wav, flac):
    with wave.open(str(wav), 'rb') as src:
        shape = (src.getframerate(), src.getnchannels(), 8 * src.getsampwidth(), src.getnframes())
        pcm = src.readframes(src.getnframes())
    with flac.open('rb') as encoded:
        header = encoded.read(26)
    if header[:4] != b'fLaC' or header[4] & 127 or header[5:8] != b'\x00\x00\x22':
        raise ValueError(f'{flac.name} lacks FLAC STREAMINFO')
    info = int.from_bytes(header[18:26], 'big')
    decoded = (info >> 44, 1 + ((info >> 41) & 7), 1 + ((info >> 36) & 31), info & (2**36 - 1))
    if decoded != shape or shape[2] != 16:
        raise ValueError(f'{flac.name} has {decoded}, expected {shape} at 16 bits')
    data = subprocess.run(['ffmpeg', '-v', 'error', '-xerror', '-i', flac, '-f', 's16le', '-'],
                          stdout=subprocess.PIPE, check=True).stdout
    if data != pcm:
        raise ValueError(f'{flac.name} differs from {wav.name}')
    print(f'{flac.name}  {len(pcm) // (2 * shape[1]):,} frames, '
          f'{flac.stat().st_size:,} bytes, PCM identical')


def rebuild(wav):
    # Keep both the block size and predictor order within the FLAC subset.
    # A seekable output lets FFmpeg finalize frame count and PCM checksum.
    target = wav.with_suffix('.flac')
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        output = Path(tmp) / target.name
        subprocess.run([
            'ffmpeg', '-v', 'error', '-xerror', '-i', wav, '-map_metadata', '-1',
            '-fflags', '+bitexact', '-flags:a', '+bitexact', '-metadata_header_padding', '0',
            '-c:a', 'flac', '-compression_level', '12', '-frame_size', '4096',
            '-max_prediction_order', '12', '-exact_rice_parameters', '1',
            '-lpc_type', 'cholesky', '-lpc_passes', '4', output
        ], check=True)
        verify(wav, output)
        output.replace(target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='verify the shipped files without writing')
    args = parser.parse_args()
    for name in ('paddock', 'island'):
        source = SOUND / (name + '.wav')
        if args.check:
            verify(source, source.with_suffix('.flac'))
        else:
            rebuild(source)
