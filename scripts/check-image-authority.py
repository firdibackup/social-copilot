"""Execute the production prompt builder with QuickJS; no image calls."""
import json,re,sys
from pathlib import Path
sys.path.insert(0,'/tmp/carousely-qa')
import quickjs
s=(Path(__file__).resolve().parents[1]/'src/lib/image-ai.ts').read_text()
s=s[s.index('const ROLE_LINES:'):s.index('const SKIPPED_LABELS:')]
s=re.sub(r'interface ImageContext \{.*?\n\}', '', s, flags=re.S)
s=re.sub(r': Record<[^>]+>', '', s)
s=s.replace('image: PromptImage','image').replace('role: SlideRole | null','role').replace('index: number','index').replace('context: ImageContext','context').replace('brand: BrandVisual | null','brand').replace('brand: BrandVisual','brand').replace('styled: boolean','styled').replace('const lines: string[]','const lines').replace('): string[]',')').replace('): string',')')
s=s.replace("input: Pick<ImageInput, 'scene' | 'headline' | 'format' | 'slide'>",'input').replace('images: PromptImage[]','images').replace('const layoutRole: LayoutRole','const layoutRole').replace('export ','')
s=re.sub(r'input &[^\n]*,','input,',s)
s=re.sub(r'(\w+): boolean',r'\1',s)
c=quickjs.Context();c.eval("const IMAGE_FORMATS={'4:5':{aspect:'4:5'}};const HEADLINE_MAX_LENGTH=300;const DEFAULT_HEADING_FONT='DefaultHead',DEFAULT_BODY_FONT='DefaultBody';const styleForBrand=()=>null;const logoClearanceRule=()=>'';");c.eval(s)
brand=dict(name='Test',colors=[dict(role='latar',hex='#123456')],headingFont='BrandHead',bodyFont='BrandBody')
def prompt(images):
 return c.eval('buildImagePrompt('+json.dumps(dict(scene='reference geometry',headline='Title\nBody',format='4:5',slide=dict(index=2,count=5,role='isi')))+','+json.dumps(brand)+','+json.dumps(images)+')')
p=prompt([dict(kind='reference',label='isi')])
assert 'Copy its layout' in p and '#123456' in p  # user 9a8274f: a chosen reference keeps its type; brand owns colours
assert 'text is the main element and takes the larger share' not in p, 'Reference geometry overridden by generic text/photo ratio'
assert 'text is the main element and takes the larger share' in prompt([]), 'No-reference fallback lost'
print('PASS: reference geometry owns ratio; brand owns palette; fallback retained')

# Visual relevance (Karsindo verb slide, gen 1244): template photo slot filled with blank tiles/arrows/plant.
t=prompt([dict(kind='example')])
assert 'photo area' in t and 'labelled diagram or table' in t, 'Template photo slot not adaptable to content'
assert 'decorative or symbolic objects' in t, 'Decorative symbolic objects not banned'
o=prompt([dict(kind='product',note='Outdoor Gym'),dict(kind='example')])
assert 'the only picture' in o, 'Owner photo must not compete with AI illustration'
assert 'decorative or symbolic objects' in prompt([]), 'Relevance rule must apply without a template too'
ca=(Path(__file__).resolve().parents[1]/'src/lib/content-ai.ts').read_text()
c2=quickjs.Context()
c2.eval(re.search(r'const VISUAL_FORM_RULE =\n.*?\n',ca,re.S).group(0) if 'VISUAL_FORM_RULE' in ca else '')
for rules in ('SLIDE_RULES','SINGLE_SLIDE_RULES'):
 c2.eval(re.search(r'const '+rules+r' = \[.*?\n\]', ca, re.S).group(0))
 r=c2.eval(rules+".join('\\n')")
 assert 'bentuk visual' in r and 'diagram atau tabel berlabel' in r and 'dekoratif' in r, rules+' lacks content-driven visual form'
 assert 'subjek, tempat, komposisi, suasana' not in r and 'subjek, komposisi, dan suasana' not in r, rules+' still forces an object scene'
print('PASS: visual form follows slide content; template photo slot adaptable; owner photo wins')
