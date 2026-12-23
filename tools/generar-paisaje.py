#!/usr/bin/env python3
"""Dibuja el paisaje de ciudad (el de todas las ciudades menos Barcelona y sus alrededores) y lo
escribe en src/components/portada/Paisaje.astro, entre las marcas de «Las demás ciudades».

Uso, desde la raíz del repo: python3 tools/generar-paisaje.py

Unidades como en Paisaje.astro: y = 0 es el horizonte (hacia arriba, negativo) y x = 0, el
campanario. Una sola iglesia: en las cabeceras de PC se ven unas 1.200 unidades y repetida canta.
"""
import random
import math
import re
def cad(f,a=-900,b=900,p=15):
    pts=[(x,f(x)) for x in range(a,b+1,p)]
    n=lambda v:('%.1f'%v).rstrip('0').rstrip('.')
    return f'M{a} 0'+''.join(f'L{n(x)} {n(-y)}' for x,y in pts)+'V0Z'
g=lambda x,c,h,w:h*math.exp(-((x-c)/w)**2)
# Sierra al fondo: larga y suave, sin una cumbre que se reconozca
monte=lambda x:24+g(x,-40,30,150)+g(x,175,19,120)+g(x,-330,24,150)+g(x,-640,14,130)+g(x,470,25,170)+g(x,790,14,120)
cerca=lambda x:13+g(x,90,13,130)+g(x,-190,12,120)+g(x,-520,11,170)+g(x,360,9,130)+g(x,680,14,150)
# Lo que sobresale de la ciudad: iglesia con campanario y cúpula, y unos bloques altos
def rect(x,y,w,h): return f'M{x} {-y-h}h{w}v{h}h{-w}z'
def iglesia(o):
    d=rect(o-8,0,16,54)+rect(o-9.5,41,19,1.8)+rect(o-9.5,54,19,2)           # torre y cornisas
    d+=f'M{o-7} -56L{o} -70L{o+7} -56z'+rect(o-.5,69,1,7)+rect(o-2,73,4,1)      # chapitel y cruz
    d+=rect(o+8,0,40,30)+f'M{o+6} -30L{o+28} -38L{o+50} -30z'                 # nave
    d+=rect(o+22,34,18,7)+f'M{o+21} -41a10 11 0 0 1 20 0z'+rect(o+30.4,51,1.2,5)  # cúpula
    return d
def bloques(o): return rect(o,0,17,44)+rect(o+4,44,8,3)+rect(o+21,0,14,36)+rect(o+39,0,19,40)+rect(o+44,40,1,7)
sil=''.join([iglesia(0),bloques(118),bloques(-150),bloques(-440),bloques(-330),bloques(-640),bloques(430),bloques(560),bloques(330)])
def vent(o): # campanario: dos huecos con campana
    return ''.join(f'M{x} -45v-4.5a1.9 1.9 0 0 1 3.8 0v4.5z' for x in (o-5.2,o+1.4))
v=''.join(vent(o) for o in (0,))
b=''
random.seed(4)
for o in (118,-150,-330,-440,-640,430,560,330):
    for x0,top in ((3.5,40),(10.5,40),(23.5,32),(29.5,32),(42,36),(48,36),(53.5,36)):
        for y in range(top,29,-6):
            if random.random()<.6: b+=f'M{o+x0} {-y}h2.4v3h-2.4z'
t=lambda s:re.sub(r'(\.\d)\d+',r'\1',s)
bloque=f'''    {{/* Las demás ciudades: sierra suave, iglesia con campanario y bloques, sin nada que se reconozca (tools/generar-paisaje.py) */}}
    <g class="de-ciudad">
      <path class="monte" d="{cad(monte)}" />
      <path class="cerca" d="{cad(cerca)}" />
      <path class="ciudad" d="{t(sil)}" />
      <path class="ventana-templo" d="{t(v)}" />
      <path class="ventana" d="{t(b)}" />
    </g>
'''
P='src/components/portada/Paisaje.astro'; s=open(P).read()
if 'de-ciudad' in s: s=re.sub(r'    (?:<!--|\{/\*) Las demás ciudades.*?\n    </g>\n',lambda m:bloque,s,flags=re.S)
else:
    a='<svg class="capa-monte" viewBox="-900 -120 1800 120">\n'; i=s.index(a)+len(a); j=s.index('  </svg>',i)
    s=s[:i]+'    <g class="de-barcelona">\n'+re.sub('^',"  ",s[i:j].rstrip('\n'),flags=re.M)+'\n    </g>\n'+bloque+s[j:]
open(P,'w').write(s); print(len(bloque))
