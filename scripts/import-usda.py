"""Run from the repository root with the official SR Legacy CSV ZIP as argument."""
import csv, hashlib, io, json, pathlib, sys, zipfile
archive = pathlib.Path(sys.argv[1])
if hashlib.sha256(archive.read_bytes()).hexdigest() != 'b80817294b8850530aaedf2e515c02593b1824f763a0ff356e5c2081643e6fd0':
    raise ValueError("Unreviewed USDA release")
with zipfile.ZipFile(archive) as z:
    def rows(name):
        with z.open('FoodData_Central_sr_legacy_food_csv_2018-04/'+name+'.csv') as f:
            yield from csv.DictReader(io.TextIOWrapper(f,encoding='utf-8-sig'))
    fields = ['1008','1003','1005','1004','1079']
    foods = {r['fdc_id']:[r['description'],{}] for r in rows('food')}
    for r in rows('food_nutrient'):
        key=r['nutrient_id']
        if key in fields and r['amount']:
            v=float(r['amount'])
            if not 0<=v<=1000: raise ValueError(r)
            foods[r['fdc_id']][1][key]=v
    data=[[int(k),name,*[d.get(n) for n in fields]] for k,(name,d) in foods.items()]
    print(len(data),'rows,',sum(None not in r[:6] for r in data),'with energy and macros')
    pathlib.Path('src/data/usda.json').write_text(json.dumps(data,separators=(',',':'),allow_nan=False)+'\n')
