import test from 'node:test';
import assert from 'node:assert/strict';
import {resizePlacement,instagramPostRatio} from '../src/lib/images/resizeLayout.ts';
test('contain preserves entire square and centers Story padding',()=>assert.deepEqual(resizePlacement(1000,1000,1080,1920,'contain'),{x:0,y:420,width:1080,height:1080}));
test('cover fills canvas with symmetric crop',()=>assert.deepEqual(resizePlacement(1000,1000,1080,1920,'cover'),{x:-420,y:0,width:1920,height:1920}));
test('stretch fills requested dimensions exactly',()=>assert.deepEqual(resizePlacement(1000,1000,800,600,'stretch'),{x:0,y:0,width:800,height:600}));
test('invalid and excessive output sizes are rejected',()=>{for(const [w,h] of [[0,10],[NaN,10],[1.5,10],[4097,100],[4096,4096]])assert.throws(()=>resizePlacement(100,100,w,h,'contain'));});
test('feed simulation matches publishing ratio constraints',()=>{assert.equal(instagramPostRatio(1080,1920),0.8);assert.equal(instagramPostRatio(3000,1000),1.91);assert.equal(instagramPostRatio(1080,1080),1);});
