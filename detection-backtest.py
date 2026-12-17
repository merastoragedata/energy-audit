import sys,openpyxl,datetime as d,collections,statistics as st
f=openpyxl.load_workbook(sys.argv[1],data_only=True,read_only=True);F=f['Form Responses 2']
it=F.iter_rows(values_only=True);hd=[' '.join(str(x).split()) if x else '' for x in next(it)];hd+=['']*(60-len(hd))
rows=[tuple(r)+(None,)*(60-len(r)) for r in it if r and r[0] and len(r)>2 and isinstance(r[2],d.datetime)]
n=lambda x:isinstance(x,(int,float))
# duplicates
g=collections.defaultdict(list)
for r in rows:g[r[2].date()].append(r)
for k,v in sorted(g.items()):
  if len(v)>1:
    df=[(hd[i][-34:],v[0][i],v[-1][i]) for i in range(3,52) if v[0][i]!=v[-1][i]]
    print('DUP',k,len(v),'differs in',len(df),df[:3])
last={k:v[-1] for k,v in g.items() if k>=d.date(2025,9,1)}
days=sorted(last);R=4294967.296
ch=[i for i in range(3,52) if 'SPARE' not in hd[i] and 'FUTURE' not in hd[i] and hd[i] and 'MSEDCL' not in hd[i] and sum(n(last[k][i]) for k in days)>300]
print('channels',len(ch))
def cands(v,lo,hi,exp,others):
  s=f'{v:.2f}'.rstrip('0').rstrip('.');C={}
  def add(x,w):
    try:x=float(x)
    except:return
    if lo<=x<=hi and x!=v:C.setdefault(round(x,3),w)
  for k in(10,100,1000):add(v/k,'decimal');add(v*k,'decimal')
  for j in range(len(s)-1):
    if '.' not in s[j:j+2]:add(s[:j]+s[j+1]+s[j]+s[j+2:],'swap')
  for j in range(len(s)):add(s[:j]+s[j+1:],'extra')
  for j in range(len(s)):
    if s[j]!='.':
      for c in '0123456789':add(s[:j]+c+s[j+1:],'wrong digit')
  for j in range(len(s)+1):
    for c in '0123456789':add(s[:j]+c+s[j:],'missing digit')
  for nm,x in others:add(x,'other bay '+nm)
  return sorted(C.items(),key=lambda z:abs(z[0]-exp))
tot=det=has=top=top3=top5=fa=okn=0;kinds=collections.Counter();missed=[];fal=collections.Counter()
for i in ch:
  ser=[(k,last[k][i]) for k in days if n(last[k][i])]
  # unwrap rollover
  off=0;S=[];
  for k,v in ser:
    if S and S[-1][1]-off>4.2e6 and v<2e5 and S[-1][1]<4.4e6: off+=R
    S.append((k,v+(off if v+off<4e7 else 0),v))
  # robust truth: longest non-decreasing chain
  V=[x[1] for x in S];import bisect
  t=[];ti=[];pr=[None]*len(V)
  for a,x in enumerate(V):
    p=bisect.bisect_right(t,x)
    pr[a]=ti[p-1] if p else None
    if p==len(t):t.append(x);ti.append(a)
    else:t[p]=x;ti[p]=a
  a=ti[-1];good=set()
  while a is not None:good.add(a);a=pr[a]
  gl=sorted(good);rates=[(V[b]-V[a])/(S[b][0]-S[a][0]).days for a,b in zip(gl,gl[1:])]
  cap=max(60,sorted(rates)[int(len(rates)*.98)]*1.6)
  for q in range(1,len(V)):
    pg=[a for a in gl if a<q]
    if not pg: continue
    a=pg[-1];ng=[b for b in gl if b>q]
    dd=(S[q][0]-S[a][0]).days;rc=[rates[z] for z in range(max(0,len(pg)-8),len(pg)-1)] or [0]
    m=st.median(rc);lo,hi,ex=V[a],V[a]+cap*dd,V[a]+m*dd
    flag=V[q]<lo-.005 or V[q]>hi
    wrong=q not in good and (not ng or V[q]<V[a]-.005 or V[q]>V[ng[0]]+.005)
    if wrong:
      tot+=1;det+=flag
      if not flag:missed.append((str(S[q][0]),hd[i][-38:],V[a],V[q],V[ng[0]] if ng else None))
      else:
        ad=V[q]-S[q][2];C=cands(S[q][2],lo-ad,hi-ad,ex-ad,[(hd[o],last[S[q][0]][o]) for o in ch if o!=i and n(last[S[q][0]][o])])
        tr=[x for x,(c,w) in enumerate(C) if ng and lo<=c+ad<=V[ng[0]]+.005]
        if tr:has+=1;kinds[C[tr[0]][1].split(' Karjat')[0][:12]]+=1
        top3+=any(x<3 for x in tr);top+=0 in tr
    else:
      okn+=1;fa+=flag
      if flag:fal[hd[i][-38:]]+=1
print('wrong',tot,'detected at entry',det,'true value among options',has,'top1',top,'top3',top3);print('correct readings',okn,'false alarms',fa,fal.most_common(8));print(kinds);print(len(missed),missed[:14])
for nm in('LV (BAY-204) - Export','( BAY-209) - Import'):
  i=[x for x in ch if hd[x].endswith(nm)][0];print(hd[i],[(str(k),last[k][i]) for k in days[-6:]])
