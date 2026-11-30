import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
const file = readFileSync('src/components/Gallery.tsx','utf8');
const code = transformSync(file.slice(file.indexOf('const LazyImage:'),file.indexOf('const LazyVideoPreview:')) + '\nreturn LazyImage;', {loader:'tsx',jsx:'transform'}).code;
function mount(props, complete = false) {
 const slots=[], pending=[]; let index=0, dirty=true, tree, visible;
 const image={complete,naturalWidth:complete?1080:0};
 const state=initial=>{const i=index++; if(!(i in slots)) slots[i]=typeof initial==='function'?initial():initial;return [slots[i],v=>{const next=typeof v==='function'?v(slots[i]):v;if(next!==slots[i]){slots[i]=next;dirty=true;}}];};
 const ref=initial=>{const i=index++;return slots[i]??=( {current:initial} );};
 const effect=(fn,deps)=>{const i=index++;if(!slots[i]||deps.some((v,j)=>!Object.is(v,slots[i].deps[j]))){pending.push(()=>{slots[i]?.cleanup?.();slots[i]={deps,cleanup:fn()};});}};
 const React={createElement:(type,p,...children)=>({type,props:p||{},children})};
 const Observer=class{constructor(cb){visible=cb;} observe(){} disconnect(){}};
 const component=new Function('React','useLocale','useState','useRef','useEffect','useLayoutEffect','IntersectionObserver','refreshMediaAccessUrl','AlertCircle',code)(React,()=>({t:x=>x}),state,ref,effect,effect,Observer,async x=>x,()=>null);
 const attach=node=>{if(!node||typeof node!=='object')return;if(node.props?.ref)node.props.ref.current=node.type==='img'?image:{};node.children?.flat().forEach(attach);};
 const flush=()=>{for(let i=0;dirty&&i<20;i++){dirty=false;index=0;tree=component(props);attach(tree);while(pending.length)pending.shift()();}return tree;};
 const img=()=>tree.children.flat().find(x=>x?.type==='img');
 flush();visible([{isIntersecting:true}]);flush();
 return {img,load(){image.complete=true;image.naturalWidth=1080;img().props.onLoad({currentTarget:image});flush();},update(next){props={...props,...next};dirty=true;flush();},hide(){visible([{isIntersecting:false}]);flush();}};
}
test('renewing original URL while thumbnail stays identical does not hide the loaded card',()=>{
 const card=mount({src:'original?token=old',thumbSrc:'thumb',alt:'test'});card.load();
 card.update({src:'original?token=new'});
 assert.match(card.img().props.className,/opacity-100/);
});
test('a cached image becomes visible without a new load event',()=>{
 const card=mount({src:'cached',alt:'test'},true);
 assert.match(card.img().props.className,/opacity-100/);
});
test('a visible card retains its image when intersection changes during gallery layout',()=>{
 const card=mount({src:'original',alt:'test'});card.load();card.hide();
 assert.equal(card.img().props.src,'original');assert.match(card.img().props.className,/opacity-100/);
});
