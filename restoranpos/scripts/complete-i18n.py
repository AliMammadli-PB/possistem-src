#!/usr/bin/env python3
"""Developer-only catalog completion. Sends public UI labels only; never runs in POS.

Existing translations take precedence. Each successful batch is cached, so an
interruption can be resumed. No customer data, credentials or model API is used.
"""
import concurrent.futures, json, pathlib, re, time, urllib.parse, urllib.request

ROOT=pathlib.Path(__file__).resolve().parents[1]
SOURCE=json.loads((ROOT/'i18n/source.json').read_text())
META=json.loads((ROOT/'i18n/catalog-meta.json').read_text())
SKIP=set(META['excluded'])
LANGS='az tr en ru de fr es it pt nl pl uk ro bg cs hu el sv ka kk uz ky tk tg fa ar zh ja ko hi id vi'.split()
CACHE=ROOT/'i18n/translation-cache.json'
translations=json.loads(CACHE.read_text()) if CACHE.exists() else {}

def read(id):
    out={}
    for f in sorted((ROOT/'i18n').glob(id+'*.tsv')):
        if not (f.name==id+'.tsv' or f.name.startswith(id+'.')): continue
        for line in f.read_text().splitlines():
            if '\t' not in line: continue
            index,text=line.split('\t',1)
            if index.isdigit() and int(index)<len(SOURCE) and text.strip(): out.setdefault(int(index),text.replace('\\n','\n').replace('\\t','\t'))
    return out

old={id:read(id) for id in LANGS}
aliases=META['aliases']
# Prefer the explicitly maintained bilingual POS dictionaries over machine text.
canonical={v:k for k,v in aliases['az'].items()}
pivot=[];overrides=META.get('english',{})
for i,s in enumerate(SOURCE):
    pivot.append(overrides.get(s,canonical.get(s, old['en'].get(i,s))))

def batch_translate(texts,sl,tl):
    if not texts:return []
    payload=[]; placeholders=[]
    for s in texts:
        found=[]
        def token(m):
            found.append(m.group());return 'PSPH'+str(len(found)-1)+'X'
        payload.append(re.sub(r'\$?\{[^{}]+\}|%[sdif]',token,s))
        placeholders.append(found)
    q=urllib.parse.urlencode([('client','dict-chrome-ex'),('sl',sl),('tl',tl)]+[('q',s) for s in payload])
    for attempt in range(5):
        try:
            req=urllib.request.Request('https://translate.googleapis.com/translate_a/t?'+q,headers={'User-Agent':'Mozilla/5.0'})
            with urllib.request.urlopen(req,timeout=45) as response: result=json.load(response)
            if not isinstance(result,list) or len(result)!=len(texts): raise ValueError('unaligned translation response')
            out=[]
            for value,found,original_text in zip(result,placeholders,texts):
                if isinstance(value,list): value=value[0]
                if not isinstance(value,str) or not value.strip(): raise ValueError('empty translation')
                valid=True
                for i,original in enumerate(found):
                    value,n=re.subn(r'PSPH\s*'+str(i)+r'\s*X',lambda m:original,value,flags=re.I)
                    if n!=1: valid=False;break
                if not valid:
                    # Some languages transliterate protected Latin markers. In
                    # that case translate the surrounding fragments separately
                    # and restore the original interpolation bytes verbatim.
                    fragments=re.split(r'(\$?\{[^{}]+\}|%[sdif])',original_text)
                    positions=[i for i,p in enumerate(fragments) if i%2==0 and re.search(r'[^\W\d_]',p)]
                    rendered=batch_translate([fragments[i] for i in positions],sl,tl)
                    for index,text in zip(positions,rendered):
                        old_fragment=fragments[index]
                        fragments[index]=old_fragment[:len(old_fragment)-len(old_fragment.lstrip())]+text.strip()+old_fragment[len(old_fragment.rstrip()):]
                    value=''.join(fragments)
                out.append(value)
            return out
        except Exception:
            if attempt==4: raise
            time.sleep(min(20,2**attempt))

def batches(values):
    part=[];size=0
    for v in values:
        n=len(urllib.parse.quote(v))*1.1
        if part and (size+n>5500 or len(part)>=25): yield part;part=[];size=0
        part.append(v);size+=n
    if part:yield part

def run(id,sl,values):
    table=translations.setdefault(sl+'>'+id,{})
    missing=[v for v in dict.fromkeys(values) if v not in table]
    jobs=list(batches(missing));print(id,sl,'missing',len(missing),'batches',len(jobs),flush=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        work={pool.submit(batch_translate,part,sl,id):part for part in jobs}
        for n,f in enumerate(concurrent.futures.as_completed(work),1):
            part=work[f];out=f.result();table.update(zip(part,out));CACHE.write_text(json.dumps(translations,ensure_ascii=False))
            if n%10==0 or n==len(jobs):print(id,n,'/',len(jobs),flush=True)
    return table

# Complete the AZ -> English pivot for legitimate strings that lack bilingual data.
need=[s for i,s in enumerate(SOURCE) if i not in SKIP and i not in old['en'] and s not in canonical and re.search('[əƏıİşŞğĞçÇöÖüÜ]',s)]
english=run('en','az',need)
for i,s in enumerate(SOURCE):
    if s in english and s not in canonical and s not in overrides:pivot[i]=english[s]

for id in LANGS:
    entries=old[id];alias=aliases.get(id,{})
    known={pivot[i]:text for i,text in entries.items() if i not in SKIP and (id=='az' or SOURCE[i] not in overrides)}
    known.update(alias)
    if id=='en':known.update({p:p for p in pivot})
    if id=='az':known.update({pivot[i]:s for i,s in enumerate(SOURCE) if i not in SKIP and re.search('[əƏıİşŞğĞçÇöÖüÜ]',s)});known.update(alias)
    missing=[p for i,p in enumerate(pivot) if i not in SKIP and p not in known and re.search(r'[^\W\d_]',p)]
    translated=run(id,'en',missing) if missing else {}
    lines=[]
    for i,s in enumerate(SOURCE):
        if i in SKIP:continue
        text=(pivot[i] if id=='en' else None) or (entries.get(i) if id=='az' or s not in overrides else None) or known.get(pivot[i]) or translated.get(pivot[i]) or s
        # Keep the source's boundary spaces and control-character structure.
        text=s[:len(s)-len(s.lstrip())]+text.strip()+s[len(s.rstrip()):]
        lines.append(str(i)+'\t'+text.replace('\n','\\n').replace('\t','\\t'))
    (ROOT/'i18n'/f'{id}.complete.tsv').write_text('\n'.join(lines)+'\n')
    print(id,'complete',len(lines),flush=True)
