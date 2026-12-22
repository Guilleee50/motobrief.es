#!/usr/bin/env python3
"""¿Con cuántos días de antelación vale la previsión para «Ruta del finde»?

Previsiones hechas de 0 a 6 días antes (Open-Meteo Previous Runs) frente a lo medido por Meteocat en
seis estaciones de zonas de curvas, dic 2024 - nov 2026, en bloques de 9-14 y 14-19 h (lluvia: 0,5 mm).
Con best_match, acierta cuál de dos días seguidos será el seco (uno llovió y el otro no; empate = 50 %):
1 día 78 %, 2 días 76 %, 3 días 72 %, 4 días 69 %, 5 días 64 %, 6 días 59 %. Avisos de lluvia que
fallan: 50, 55, 61, 67, 70 y 75 %. ECMWF e ICON no eligen mejor. De ahí DIAS y LEJANO_DESDE (src/lib/rutas.ts).

Uso: python3 tools/comparar-dias.py   (descarga en ./datos; tarda, y puede dar 429: repetirlo sigue donde iba)
"""
import json,sys,time,urllib.parse,urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone,timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
M=ZoneInfo('Europe/Madrid');D=Path('datos');D.mkdir(exist_ok=True)
ST={'VX':'Montseny','UF':'Garraf','D5':'Collserola','WQ':'Montsec','XR':'Prades','WV':'Bergueda'}
MOD=['best_match','ecmwf_ifs025','icon_seamless'];N=range(7)
A,B='2024-12-01','2026-11-30'
def get(u,p):
    p=D/p
    if p.exists(): return json.loads(p.read_text())
    for i in range(2):
        try:
            with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'comparar-prevision'}),timeout=25) as r: b=r.read()
            p.write_bytes(b);return json.loads(b)
        except Exception as e: err=e;time.sleep(4)
    print('FALLO',p,err);return None
E={r['codi_estacio']:r for r in get('https://analisi.transparenciacatalunya.cat/resource/yqwd-vj5e.json?$limit=1000','est.json') or sys.exit('Sin estaciones')}
def prev(a):
    s,m,x,y=a;r=E[s]
    v=['precipitation','temperature_2m'];h=','.join(k if n==0 else f'{k}_previous_day{n}' for k in v for n in N)
    q=urllib.parse.urlencode(dict(latitude=r['latitud'],longitude=r['longitud'],elevation=r['altitud'],start_date=x,end_date=y,hourly=h,models=m,timezone='GMT',timeformat='unixtime'))
    return a,get(f'https://previous-runs-api.open-meteo.com/v1/forecast?{q}',f'p_{s}_{m}_{x}.json')
def obs(a):
    s,v=a;q=urllib.parse.urlencode({'$where':f"codi_variable='{v}' AND codi_estacio='{s}' AND data_lectura between '{A}T00:00:00' and '{B}T23:59:59'",'$select':'data_lectura,valor_lectura','$limit':'100000'})
    return a,get(f'https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json?{q}',f'o_{s}_{v}.json')
PER=[('2024-12-01','2025-05-31'),('2025-06-01','2025-11-30'),('2025-12-01','2026-05-31'),('2026-06-01','2026-11-30')]
with ThreadPoolExecutor(3) as ex, ThreadPoolExecutor(3) as ex2:
    f=ex.map(prev,[(s,m,*p) for s in ST for m in MOD for p in PER]);o=ex2.map(obs,[(s,v) for s in ST for v in('35','32')])
    P=list(f);O=dict(o)
def blq(t):
    d=datetime.fromtimestamp(t,M);h=d.hour
    return (d.date(),'M' if 9<=h<14 else 'T') if 9<=h<19 else None
ob={};ot={}
for s in ST:
    c=defaultdict(list)
    for r in O[(s,'35')] or []:
        t=int(datetime.fromisoformat(r['data_lectura'][:19]).replace(tzinfo=timezone.utc).timestamp());b=blq(t)
        if b: c[b].append(float(r['valor_lectura']))
    ob[s]={b:sum(v) for b,v in c.items() if len(v)==10}
    c=defaultdict(list)
    for r in O[(s,'32')] or []:
        t=int(datetime.fromisoformat(r['data_lectura'][:19]).replace(tzinfo=timezone.utc).timestamp());b=blq(t)
        if b: c[b].append(float(r['valor_lectura']))
    ot[s]={b:min(v) for b,v in c.items() if len(v)==10}
pr=defaultdict(lambda:defaultdict(list));pt=defaultdict(lambda:defaultdict(list))
for (s,m,x,y),j in P:
    if not j or 'hourly' not in j: print('sin',s,m,x,str(j)[:100]);continue
    H=j['hourly']
    for n in N:
        for k,dst,off in(('precipitation',pr,3600),('temperature_2m',pt,0)):
            k=k if n==0 else f'{k}_previous_day{n}'
            for t,v in zip(H['time'],H.get(k) or []):
                b=blq(t-off)
                if v is not None and b: dst[(s,m,n)][b].append(v)
U=.5
print('Bloques 9-14 y 14-19 h; lluvia = 0,5 mm o mas en el bloque\n')
for m in MOD:
    print(m);print('dias  bloques  llueve%  detecta falsas  CSI  si dice seco,llueve%  elige bien entre 2 dias seguidos  MAE minima')
    for n in N:
        a=b=c=d=0;ok=tot=0;er=[]
        for s in ST:
            f={k:sum(v) for k,v in pr[(s,m,n)].items() if len(v)==5};o=ob[s];K=f.keys()&o.keys()
            for k in K:
                F,R=f[k]>=U,o[k]>=U;a+=F and R;b+=F and not R;c+=R and not F;d+=not F and not R
            dia=lambda q:{x:max(q[(x,'M')],q[(x,'T')]) for x,_ in q if (x,'M') in q and (x,'T') in q}
            df,do=dia(f),dia(o)
            for x in df:
                y=x+timedelta(1)
                if y in df and x in do and y in do and (do[x]>=U)!=(do[y]>=U):
                    tot+=1
                    if (df[x]>=U)!=(df[y]>=U): ok+=(df[x]<df[y])==(do[x]<do[y])
                    else: ok+=.5
            er+=[abs(min(v)-ot[s][k]) for k,v in pt[(s,m,n)].items() if len(v)==5 and k in ot[s]]
        T=a+b+c+d
        if T: print(f'{n:3} {T:8} {100*(a+c)/T:7.0f} {100*a/(a+c):8.0f} {100*b/max(1,a+b):6.0f} {a/(a+b+c):6.2f} {100*c/(c+d):12.1f} {100*ok/max(1,tot):22.0f} (de {tot}) {sum(er)/max(1,len(er)):12.1f}')
print('\nPor zona, best_match CSI dias 1,2,3,5');
for s in ST:
    r=[]
    for n in(1,2,3,5):
        f={k:sum(v) for k,v in pr[(s,'best_match',n)].items() if len(v)==5};o=ob[s];K=f.keys()&o.keys()
        h=sum(f[k]>=U and o[k]>=U for k in K);u=sum(f[k]>=U or o[k]>=U for k in K);r.append(f'{h/max(1,u):.2f}')
    print(ST[s],len(ob[s]),r)
