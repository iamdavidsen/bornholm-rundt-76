"""Small machining details and reflections for the realtime hero models.

The raised boot on the Sund was separate sheet metal plus a dark round bead
in the film. A single rolled panel is much less prone to aliasing during a
continuous trailing camera shot. Keep the paint's screen-print coordinate
through the return; the stripes must turn with the panel.
"""
from math import cos, sin, tau
from cars import X,Y,Z,seq,uvtop


def ducktail(car):
    m=car.mesh
    cross=seq(72,-1.,1.)
    def profile(u):
        x=.792*u
        edge=car.topz(x,car.y0)
        p=car.hood(x,-1.986)-Z*.0018
        end=car.end(-1,x,edge+.120*(1.-.225*u*u),.0105)
        def slope(v):
            point=p.lerp(end,v)
            point.z=p.z+(end.z-p.z)*v**1.68-.0018*v*(1.-v)
            return point
        rows=[slope(v) for v in seq(12,0.,.89)]
        a=rows[-1]
        b=a.lerp(end,.72)
        c=end+Z*.005
        d=end-Z*.018
        for t in seq(7)[1:]:
            s=1.-t
            rows.append(a*s**3+b*(3*s*s*t)+c*(3*s*t*t)+d*t**3)
        # A gentle convex return, with a recessed flange near the badge.
        rows.extend(car.end(-1,x,edge+h*(1.-.225*u*u),over) for h,over in
                    ((.071,.0094),(.033,.0063),(.003,.0039),(-.009,.0032),
                     (-.012,.0027),(-.014,.0013),(-.015,-.002)))
        return rows
    columns=[profile(u) for u in cross]
    rows=list(zip(*columns))
    m.grid(rows,'bodyprint',uv=[[uvtop(p) for p in row] for row in rows],flip=True)
    m.poly(columns[0],'paint',flip=True)
    m.poly(columns[-1],'paint')


def registration(car,kind):
    m=car.mesh
    z={'gt':.546,'rs':.584,'rally':.556,'wedge':.546}[kind]
    y=.067 if kind in ('gt','rs') else .070
    for sign in (-1,1):
        p=car.end(-1,0.,z,y)+X*sign*(.219 if kind in ('gt','rs') else .226)
        m.cylinder(p,-Y,.0058,.0028,'alloy',12,.0008)
        h=X*.0035+Z*.0012*sign
        m.rod(p-Y*.0015-h,p-Y*.0015+h,.00057,'black',5)
    if kind!='gt':return
    for sign in (-1,1):
        for step in (0,1):
            p=car.end(-1,sign*(.428+step*.212),.548,.046)
            # Cupped transparent covers catch the moving sky. The original
            # concentric Fresnel elements and their plated hubs are behind.
            m.lathe(p,-Y,[(.082,-.001),(.082,.037),(.081,.0465),(.078,.0505),
                           (.065,.053),(.041,.0545),(.032,.055),(.018,.056),(.009,.0563)],
                    'lampglass',48)
            for a in range(3):
                angle=tau*(a/3+.25)
                screw=p-Y*.034+(X*cos(angle)+Z*sin(angle))*.087
                m.cylinder(screw,-Y,.0028,.006,'alloy',10,.00065)


def dress(car,kind):
    """Run on the unmodified film assembly, before the one mesh commit."""
    m=car.mesh
    # Protect a small set of continuous, high-contrast shapes at grid LOD.
    # The long seals, surrounds and tailpipes must survive as closed sections.
    car.turned=[]
    car.rolled=[]
    pipe0=m.pipe
    lathe0=m.lathe
    def extrusion(points,r,mat,n=8,closed=False,smooth=True):
        begin=len(m.faces)
        pipe0(points,r,mat,n,closed,smooth)
        if (closed and r in (.0055,.018,.012,.007,.009)) or (r==.011 and mat in ('blue','gloss')):
            car.turned.append((begin,len(m.faces)))
    def rolled(*args,**kwargs):
        begin=len(m.faces)
        lathe0(*args,**kwargs)
        mat=args[3] if len(args)>3 else kwargs['mat']
        if isinstance(mat,list) and 'steel' in mat and 'well' in mat:
            car.turned.append((begin,len(m.faces)))
    m.pipe,m.lathe=extrusion,rolled
    method='back' if kind in ('gt','rs') else 'special_back'
    original=getattr(car,method)
    def back():
        if kind!='gt':
            original()
        else:
            surf=m.surf
            pipe=m.pipe
            forming=False
            def deck(f,us,vs,mat,*args,**kwargs):
                nonlocal forming
                if f.__name__=='lip':
                    forming=True
                    begin=len(m.faces)
                    ducktail(car)
                    car.rolled.append((begin,len(m.faces)))
                    return
                if forming and mat in ('bodyprint','paint'):return
                return surf(f,us,vs,mat,*args,**kwargs)
            def bead(path,radius,mat,*args,**kwargs):
                if forming and mat=='gloss' and radius==.0085:return
                return pipe(path,radius,mat,*args,**kwargs)
            m.surf,m.pipe=deck,bead
            try:original()
            finally:m.surf,m.pipe=surf,pipe
        registration(car,kind)
    setattr(car,method,back)
