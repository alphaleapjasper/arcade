"""Chromafront's plinth. Blender units are metres, with the viewer towards -Y."""
import os
import random
from math import sin, cos, exp, pi, tau

import bpy
from mathutils import Matrix, Vector

import lib
from museum import bring, give, lamp, light_up, plain, tag

CENTRE = (-1.78, 6.65, 0)


def paintball():
    origin = Matrix.Translation(CENTRE)
    helmet = origin @ Matrix.Translation((.16, .25, 0)) @ Matrix.Rotation(-.29, 4, 'Z')
    gunmetal = plain('Graphite', (.052,.065,.08), .29, .68, .35)
    rubber = plain('Carbon', (.013,.016,.022), .46)
    black = plain('Grille', (.002,.003,.005), .75)
    alloy = plain('Anodised', (.25,.29,.33), .24, .95)
    ceramic = plain('Porcelain', (.74,.77,.74), .25, .22, .36)
    orange = plain('Ember', (1,.105,.006), .22, .18, .5)
    cyan = plain('Cobalt', (.001,.32,.81), .19, .23, .7)
    amber = plain('Iridium', (.97,.245,.027), .104, .88, .52, coat_rough=.067)
    led = light_up('Track', (1,.21,.036), 6)
    ice = light_up('Ice', (.05,.72,1), 5)

    def mount(o, skin, matrix=helmet):
        o.matrix_world = matrix @ o.matrix_world
        tag(give(o, skin), 'paintball', 'paint' if skin in (ice, led) else None)
        return o

    def ring(profile, skin):
        mount(lib.smooth(lib.lathe(profile, 152)), skin, origin)

    ring([(0,0),(1.97,0),(1.99,.02),(1.99,.13),(2.05,.16),(2.05,.22),(2.03,.24),(0,.24)], gunmetal)
    ring([(0,.24),(1.81,.24),(1.81,.28),(1.79,.30),(0,.30)], rubber)
    ring([(0,.30),(.8,.3),(.8,.34),(.67,.38),(.26,.4),(.23,.44),(.23,2),(0,2)], gunmetal)
    for r,z,w,mat in [(1.99,.095,.012,led),(1.93,.24,.008,alloy),(1.83,.24,.007,ice),(.69,.38,.008,orange)]:
        mount(lib.torus(r,w,(0,0,z),major=192),mat,origin)

    # Wraparound lens and chin guard share an angular coordinate. The lower
    # boundary of the visor rises over the bridge of the nose.
    def face(a, t, gap=0):
        v = abs(a)/1.48
        top = 3.02 + .092*exp(-(a/.62)**2) - .09*v**5
        bottom = 2.21 + .24*exp(-(a/.19)**2) + .27*v**3
        z = bottom + (top-bottom)*t
        r = gap + .076*sin(t*pi) + .042*t
        return Vector(((1.04+r)*sin(a), -(1.25+r)*cos(a), z))

    def jaw(a,t,gap=0):
        v = abs(a)/1.6
        z = 1.23 + .64*v**1.8
        z += (face(a,0).z-z)*t
        r = gap + .085*sin(pi*t)
        return Vector(((.82+.22*t+r)*sin(a),-(1.07+.17*t+r+.16*exp(-(a/.33)**2))*cos(a),z))

    def panel(point, skin, u0,u1,v0,v1, gap=0, thick=.025, bevel=.008, nx=72, ny=12):
        verts, faces = [], []
        for j in range(ny+1):
            for i in range(nx+1):
                verts.append(point(u0+(u1-u0)*i/nx,v0+(v1-v0)*j/ny,gap))
                k = len(verts)-1
                if i and j:
                    faces.append((k-nx-2,k-nx-1,k,k-1))
        o = lib.new_mesh('Moulding',verts,faces)
        for p in o.data.polygons:
            p.use_smooth=True
        if thick:
            o.modifiers.new('Shell','SOLIDIFY').thickness=thick
        if bevel:
            m=o.modifiers.new('Lip','BEVEL')
            m.width,m.segments,m.angle_limit=bevel,3,.48
        mount(o,skin)

    panel(face,rubber,-1.65,1.65,-.15,1.17,-.01,.16,.021)
    panel(face,gunmetal,-1.53,1.53,-.09,1.105,.043,.074,.017)
    panel(face,orange,-1.456,1.456,-.035,1.043,.063,.034,.01)
    panel(face,amber,-1.42,1.42,0,1,.078,.04,.012,144,42)
    panel(face,ceramic,-1.56,1.56,1.095,1.17,.105,.175,.016)
    panel(jaw,rubber,-1.69,1.69,-.08,1.03,-.02,.12,.026)
    panel(jaw,gunmetal,-1.63,1.63,-.035,.974,.028,.062,.013)
    panel(jaw,ceramic,-1.54,1.54,.016,.917,.062,.055,.017)
    panel(jaw,orange,-1.58,1.58,-.046,.004,.066,.058,.009)
    panel(jaw,rubber,-.36,.36,.055,.932,.091,.037,.016)
    # Oblique breathing slots recessed into the white cheek panels.
    for s in [-1,1]:
        for i in range(10):
            a=.4+i*.099
            def vent(u,t,d):
                return jaw(u+s*.167*(t-.27), t, d)
            panel(vent,black,s*a-.027,s*a+.027,.175+.014*i,.78-.009*i,.075,.016,.006,3,11)
        # Strap ratchet, trim, centre fastener and the three team stripes.
        for radius,dx,skin in [(.344,.96,rubber),(.29,1.029,alloy),(.257,1.044,gunmetal),(.104,1.079,orange),(.065,1.095,black)]:
            o=lib.lathe([(0,0),(radius,0),(radius,.08),(radius-.012,.093),(0,.093)],64)
            o.data.transform(Matrix.Translation((s*dx,-.02,2.58)) @ Matrix.Rotation(s*pi/2,4,'Y'))
            mount(lib.smooth(o),skin)
        for i in range(3):
            mount(lib.box(.017,.044,.187,(s*1.15,.122-i*.071,2.489),bevel=.004,tilt=(.42,0)),ceramic)
    for i in range(6):
        h=.15+i*.112
        panel(jaw,black,-.28,.28,h,h+.068,.102,.014,.004,24,2)

    def strap(a,t,d):
        return Vector(((1+d)*sin(a),-(.82+d)*cos(a),2.37+.42*t))
    panel(strap,rubber,1.53,2*pi-1.53,0,1,0,.052,.01)
    panel(strap,orange,1.53,2*pi-1.53,.42,.58,.006,.01,.002)

    # A wet blue paint strike across the lens, built directly on its curvature.
    rng=random.Random(61)
    def blot(a,t,r,spiky=False):
        N=148 if spiky else 20
        verts=[face(a,t,.099)]
        for i in range(N):
            b=i*tau/N
            l = r*(1 + (.24*sin(5*b)+.14*sin(9*b)+.52*max(0,sin(13*b))**6 if spiky else .025*sin(4*b)))
            verts.append(face(a+l*cos(b),t+1.62*l*sin(b),.089))
        o=lib.new_mesh('Wet paint',verts,[(0,i+1,(i+1)%N+1) for i in range(N)])
        for poly in o.data.polygons: poly.use_smooth = True
        o.modifiers.new('Paint film','SOLIDIFY').thickness=.007
        mount(o,cyan)
    blot(.91,.49,.182,True)
    for i in range(42):
        b=rng.random()*tau
        r=rng.uniform(.16,.51)
        blot(.91+cos(b)*r,.49+.87*sin(b)*r,rng.uniform(.005,.033))

    # The actual Apex Carbine from the game, displayed on two posts above the plinth.
    skins={'body':gunmetal,'accent':orange,'grip':rubber,'steel':alloy,'balls':ice,'reticle':led}
    markers = os.path.join(lib.HERE, '..', '..', 'public', 'paintball', 'mesh', 'markers.glb')
    pieces=bring(markers,keep=['carbine_'+k for k in skins])
    assert pieces, 'Run paintball_forge.py first'
    for name,o in pieces.items():
        mount(o,skins[name.removeprefix('carbine_')],origin @ Matrix.Translation((.43,-1.34,.91)) @ Matrix.Rotation(1.61,4,'Z') @ Matrix.Rotation(.145,4,'X') @ Matrix.Scale(3.18,4))
    for dx,h in [(-.49,.94),(1.06,.765)]:
        mount(lib.box(.056,.09,h-.3,(dx,-1.34,.30),bevel=.012),gunmetal,origin)

    # Gloss-coated capsules of team paint.
    for i,(x,y,z,r) in enumerate([(-1.4,-.33,.49,.19),(-1.23,-.7,.43,.13),(1.47,-.14,.52,.22),(1.37,-.53,.43,.13),
                                  (-1.49,.22,1.8,.142),(-1.24,-.2,2.22,.09),(1.5,.32,1.25,.116),(1.64,.27,2.4,.1)]):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=48,ring_count=28,radius=r)
        o=bpy.context.object
        mount(lib.smooth(o),cyan if i%2 else orange,origin @ Matrix.Translation((x,y,z)))
    # Strip softboxes define the curvature of the orange mirror coating.
    for at,power,col,w,h in [((-2.6,-2.6,5.1),590,(1,.93,.81),3.6,.68),((3,-1,3.6),425,(.58,.8,1),.8,3),
                             ((0,1.8,4.7),760,(1,.55,.26),3,.46),((-.6,-3.1,1.75),115,(1,.93,.89),2.4,.16)]:
        lamp('AREA','paint',Vector(CENTRE)+Vector(at),Vector(CENTRE)+Vector((0,0,1.9)),power*.28,col,w,h,spread=95)
