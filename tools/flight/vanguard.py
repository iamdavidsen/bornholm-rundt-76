"""Island Guard, series V. Build game-only variants in Blender's memory.

The supplied film rigs keep their wheel, deck and exhaust datums. The
airframe lofts below are specific to the game. Nothing is written to the
film library. Coordinates are starboard, forward and up, in metres.
"""
from wt_airmesh import V, X, Y, Z
import wt_airdeck as deck

# Lark's twin fins fold towards one another and meet a raised aerofoil.
# The resulting skylight is open through the front, back and underside.
LARK_WING = [
    (.63, 3.985, -3.96, .144, .285, .059),
    (1.485, 2.67, -4.059, .110, .207, .032),
    (2.24, 1.36, -4.13, .08, .162, .027),
    (2.78, .36, -4.15, .043, .138, .023),
    (3.99, -1.31, -3.36, .008, .089, .016),
    (4.11, -1.34, -3.27, .006, .085, .014),
    (5.298, -.87, -3.087, .052, .059, .009),
    (5.35, -.88, -3.066, .051, .041, .005),
]
LARK_FIN = [
    (.06, -2.54, -5.42, 1.42, .103, .012),
    (.37, -2.91, -5.65, 1.49, .113, .012),
    (1.84, -4.25, -6.31, 1.12, .064, .007),
    (2.36, -4.46, -6.47, .83, .052, .006),
    (2.415, -4.49, -6.47, .802, .045, .004),
]
LARK_TAIL = [
    (.68, -4.06, -5.35, .117, .088, .009),
    (.983, -4.14, -7.19, .074, .101, .008),
    (1.112, -4.151, -7.196, .073, .105, .008),
    (1.686, -4.49, -7.025, .067, .097, .005),
    (3.49, -5.49, -6.61, -.25, .048, .004),
    (3.57, -5.63, -6.55, -.261, .036, .003),
]

# The carrier variant has a W section. A short forward glove flares
# around the cockpit. The outer wing is clipped and has a return fin.
MAKO_WING = [
    (.526, 3.292, -5.147, .117, .258, .081),
    (1.081, 2.245, -5.31, .096, .184, .055),
    (1.531, 1.397, -5.18, .054, .157, .041),
    (2.32, .68, -4.68, -.018, .137, .031),
    (3.76, -.18, -4.28, -.092, .104, .022),
    (4.29, -.512, -4.384, -.11, .093, .015),
    (4.367, -1.14, -4.391, -.118, .088, .014),
    (5.396, -2.082, -4.19, -.16, .051, .009),
]
MAKO_GLOVE = [
    (.57, 4.65, 1.96, .273, .092, .016),
    (1.13, 3.95, 1.911, .264, .073, .015),
    (2.672, 2.343, 1.183, .402, .044, .014),
    (2.86, 2.214, 1.179, .496, .029, .011),
]

def foil(b, rows, side, colours):
    """Loft a folded plate with a long chamfer on both faces."""
    sections = []
    for x, nose, aft, z, t in rows:
        dy = nose - aft
        sections.append([V((x*side, aft+dy*a, z+h*t)) for a,h in
                         [(1,0),(.88,.76),(.68,1),(.08,.27),(0,0),
                          (.09,-.26),(.74,-.85),(.91,-.61)]])
    b.grid(sections, colours, loop=True, flip=side<0, caps=True)

def lark_bridge(b, s):
    foil(b, [(0, -4.787, -6.12, 2.39, .112),
             (.78, -4.57, -6.388, 2.36, .098),
             (1.09, -4.67, -6.42, 2.354, .081),
             (1.242, -4.843, -6.373, 2.315, .059),
             (1.287, -4.913, -6.35, 2.298, .038)],
         s, ['edge', 'tail', 'accent', 'stencil'])
    p=V((1.208*s, -5.89, 2.347))
    b.lathe(p, Y, [(.02,-.58),(.068,-.49),(.079,.15),(.03,.93)], 'edge', 12, True)
    b.ell(p-Y*.557, (.048,.127,.037), 'pearl', 10, 5)
    # A tapered rail and short flight band sit on the upturned outer panel.
    p=V((5.287*s,-2.14,.043))
    b.lathe(p,Y,[(.025,-1.03),(.084,-.79),(.111,.56),(.078,1.05),(.005,1.544)],'tail',12,True)
    b.cylinder(p+Y*.64,Y,.113,.156,'accent',12)
    foil(b,[(5.21,-1.47,-3.07,.04,.078),(5.483,-1.90,-3.23,.33,.041),
            (5.58,-2.05,-3.33,.422,.024)],s,['edge','accent'])

def mako_return(b,s):
    foil(b,[(5.02,-1.91,-4.21,-.104,.094),(5.32,-2.19,-4.28,.071,.089),
            (5.81,-3.22,-4.677,.752,.067),(5.89,-3.5,-4.781,.926,.051),
            (5.921,-3.65,-4.737,.981,.037)],s,['edge','tail','accent','stencil'])
    p=V((s*5.777,-4.051,.755))
    b.lathe(p,Y,[(.027,-.616),(.083,-.52),(.071,.457),(.021,.766)],'edge',12,True)
    b.ell(p-Y*.58,(.051,.098,.052),'winkR' if s>0 else 'winkL',10,5)
    # The shoulders make the engines and the paired fins read together.
    p=V((s*.621,-3.597,.409))
    b.lathe(p,Y,[(.046,-1.94),(.217,-1.36),(.264,.54),(.134,1.483),(.02,2.4)],'edge',16,True)
    b.lathe(p+Z*.09,Y,[(.032,-1.79),(.152,-1.058),(.158,.425),(.026,1.395)],'tail',12,True)
    for i in range(5):
        b.plate(p+Z*.22+Y*(.33-.124*i),X,Y,.194,.075,.025,.02,'blacksteel',.003,2)
    b.cylinder((s*.685,-5.443,.477),Y,.063,.071,'pearl',10)

def install():
    deck.WINGS['mako']=MAKO_WING
    deck.TAILS['mako']=MAKO_GLOVE
    deck.WINGS['lark']=LARK_WING
    deck.TAILS['lark']=LARK_TAIL
    deck.FINS['lark']=LARK_FIN
    blade=deck.blade
    def guard(b,loft,s,kind='wing'):
        if kind!='fin' or b.C.kind!='mako':
            blade(b,loft,s,kind)
        else:
            # Preserve the UV-fitted relief and its raised decals on both
            # fin panels. Transform whole patch vertices in the loft frame.
            first=len(b.v)
            face=len(b.faces)
            blade(b,loft,1,'fin')
            for i in range(first,len(b.v)):
                x,y,z=b.v[i]
                b.v[i]=V((s*(x+.48+.511*z),.853*y-.894,.867*z-.127))
            if s<0:
                decals=set()
                for i in range(face,len(b.faces)):
                    b.faces[i]=b.faces[i][::-1]
                    if b.mats[b.mi[i]]=='ink':
                        decals.update(b.faces[i])
                # Keep the shark and registration readable from the
                # opposite side, even on the inboard tail surfaces.
                for i in decals:
                    u,v=b.uv[i]
                    center=743 if u<.36 else 2266
                    b.uv[i]=(center/2048-u,v)
            mako_return(b,s)
        if b.C.kind=='lark' and kind=='fin':
            lark_bridge(b,s)
    deck.blade=guard
