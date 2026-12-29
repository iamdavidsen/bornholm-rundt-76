"""One periodic patch of short-fetch Baltic chop.
Run ../.venv-bornholm/bin/python tools/swell.py from the game directory.
Two slopes for specular, free-surface height for the displaced mesh and
a crest mask for the onset of white water share the same spectrum.
"""
import numpy as np
from materials import web


def patch(n=768):
    # Slopes are integrated analytically in the spectrum. Use periodic
    # wave numbers throughout, so multiplying and rotating the patch does
    # not introduce a derivative discontinuity where the sampler wraps.
    rng=np.random.default_rng(41149)
    k=np.fft.fftfreq(n,1/n)
    xx,zz=np.meshgrid(k,k)
    w2=xx*xx+zz*zz
    w2[0,0]=1
    norm=np.sqrt(w2)
    down=(.881*xx+.473*zz)/norm
    spectrum=np.exp(-(14/norm)**2-(norm/175)**2)/w2**2
    shape=(.032+.85*down**4+.2*(.374*xx/norm-.928*zz/norm)**6)
    energy=rng.standard_normal((n,n))
    amplitudes=np.fft.fft2(energy)*np.sqrt(spectrum*shape)
    amplitudes[0,0]=0
    undulate=np.fft.ifft2(amplitudes).real
    dx=np.fft.ifft2(-1j*xx*amplitudes).real
    dz=np.fft.ifft2(-1j*zz*amplitudes).real
    elevation=undulate/undulate.std()
    # Steep breakers have a slightly sharper leading face. Curvature
    # and compression mark a sparse set of caps near individual crests.
    face=(1+.122*elevation).clip(.67,1.52)
    steep=np.fft.ifft2(w2*amplitudes).real
    crest=steep/steep.std()
    foam=np.maximum(0,(.58*crest+.77*elevation-.79)*.53)
    return np.dstack((128+36*(dx/dx.std())*face,
                      128+32*(dz/dz.std())*face,
                      128+38*elevation,
                      np.clip(foam*147+108,108,255)))


if __name__=="__main__":
    web("swell",patch(),94)
