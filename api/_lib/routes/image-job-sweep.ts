import { createHash, timingSafeEqual } from 'node:crypto';
import type { VercelRequest,VercelResponse } from '@vercel/node';
import { createServiceRoleClient } from '../auth.js';
import { publishImageJob, type ImageJobMessage } from '../imageJobQueue.js';

export const config={maxDuration:60};
export default async function handler(req:VercelRequest,res:VercelResponse){
  res.setHeader('Cache-Control','no-store');
  const expected=process.env.CRON_SECRET?Buffer.from(`Bearer ${process.env.CRON_SECRET}`):null;
  const authorization=req.headers?.['x-banana-cron-secret']||req.headers?.authorization||req.headers?.Authorization;
  const actual=Buffer.from(typeof authorization==='string'?authorization:'');
  if(!expected||actual.length!==expected.length||!timingSafeEqual(actual,expected)) {
    const fingerprint=(value:Buffer)=>createHash('sha256').update(value).digest('hex').slice(0,12);
    console.error('Cron auth mismatch',{route:'image-job-sweep',expectedLength:expected?.length??0,actualLength:actual.length,expectedFingerprint:expected?fingerprint(expected):null,actualFingerprint:actual.length?fingerprint(actual):null});
    return res.status(401).json({error:'Unauthorized'});
  }
  if(req.method!=='GET'&&req.method!=='POST') return res.status(405).json({error:'Method not allowed'});
  if(process.env.VERCEL_ENV&&process.env.VERCEL_ENV!=='production') return res.status(503).json({error:'Production queue only'});
  const db=createServiceRoleClient(); if(!db) return res.status(503).json({error:'Queue storage unavailable'});
  const {data,error}=await db.rpc('image_job_outbox',{p_limit:40});
  if(error){console.error('Image job outbox RPC failed:',error.code||'unknown',error.message.slice(0,240));return res.status(503).json({error:'Queue outbox unavailable'});}
  if(!Array.isArray(data)) return res.status(503).json({error:'Queue outbox unavailable'});
  const jobs=data as ImageJobMessage[];
  const outcomes=await Promise.allSettled(jobs.map(job=>publishImageJob(db,job)));
  return res.status(outcomes.some(result=>result.status==='rejected')?503:200).json({checked:jobs.length,published:outcomes.filter(result=>result.status==='fulfilled').length});
}
