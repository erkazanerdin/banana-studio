import type { VercelRequest, VercelResponse } from '@vercel/node';
import anthropicTextGenerate from './_lib/routes/anthropic-text-generate.js';
import campaignDrafts from './_lib/routes/campaign-drafts.js';
import campaignReviewShare from './_lib/routes/campaign-review-share.js';
import campaignReview from './_lib/routes/campaign-review.js';
import evolinkGenerate from './_lib/routes/evolink-generate.js';
import evolinkStatus from './_lib/routes/evolink-status.js';
import falDebug from './_lib/routes/fal-debug.js';
import falH3Video from './_lib/routes/fal-h3-video.js';
import falImageGenerate from './_lib/routes/fal-image-generate.js';
import falStatus from './_lib/routes/fal-status.js';
import falVideoScale from './_lib/routes/fal-video-scale.js';
import folderShare from './_lib/routes/folder-share.js';
import geminiGenerate from './_lib/routes/gemini-generate.js';
import geminiStatus from './_lib/routes/gemini-status.js';
import imageJobSweep from './_lib/routes/image-job-sweep.js';
import hermesSettings from './_lib/routes/hermes-settings.js';
import hermesTextGenerate from './_lib/routes/hermes-text-generate.js';
import openaiImageEnqueue from './_lib/routes/openai-image-enqueue.js';
import openaiImageGenerate from './_lib/routes/openai-image-generate.js';
import openaiImageRecover from './_lib/routes/openai-image-recover.js';
import openaiTextGenerate from './_lib/routes/openai-text-generate.js';
import openrouterTextGenerate from './_lib/routes/openrouter-text-generate.js';
import providerKeys from './_lib/routes/provider-keys.js';
import providerPreferences from './_lib/routes/provider-preferences.js';
import providerUsage from './_lib/routes/provider-usage.js';
import seedanceVideo from './_lib/routes/seedance-video.js';
import sharedFolder from './_lib/routes/shared-folder.js';
import workspaceConfig from './_lib/routes/workspace-config.js';
import youtubeStatus from './_lib/routes/youtube-status.js';
import youtube from './_lib/routes/youtube.js';
import metaAccounts from './_lib/routes/meta/accounts.js';
import metaAutomation from './_lib/routes/meta/automation.js';
import metaCallback from './_lib/routes/meta/callback.js';
import metaConnect from './_lib/routes/meta/connect.js';
import metaDataDeletionStatus from './_lib/routes/meta/data-deletion-status.js';
import metaDataDeletion from './_lib/routes/meta/data-deletion.js';
import metaPublishJobs from './_lib/routes/meta/publish-jobs.js';
import metaPublishSweep from './_lib/routes/meta/publish-sweep.js';
import metaFacebookPages from './_lib/routes/meta/facebook-pages.js';
import metaFacebookPublishJobs from './_lib/routes/meta/facebook-publish-jobs.js';
import metaFacebookPublishDrafts from './_lib/routes/meta/facebook-publish-drafts.js';

type Handler = (req: VercelRequest, res: VercelResponse) => unknown;

const handlers: Record<string, Handler> = {
  'campaign-drafts': campaignDrafts,
  'campaign-review-share': campaignReviewShare,
  'campaign-review': campaignReview,
  'anthropic-text-generate': anthropicTextGenerate,
  'evolink-generate': evolinkGenerate,
  'evolink-status': evolinkStatus,
  'fal-debug': falDebug,
  'fal-h3-video': falH3Video,
  'fal-image-generate': falImageGenerate,
  'fal-status': falStatus,
  'fal-video-scale': falVideoScale,
  'folder-share': folderShare,
  'gemini-generate': geminiGenerate,
  'gemini-status': geminiStatus,
  'image-job-sweep': imageJobSweep,
  'hermes-settings': hermesSettings,
  'hermes-text-generate': hermesTextGenerate,
  'openai-image-enqueue': openaiImageEnqueue,
  'openai-image-generate': openaiImageGenerate,
  'openai-image-recover': openaiImageRecover,
  'openai-text-generate': openaiTextGenerate,
  'openrouter-text-generate': openrouterTextGenerate,
  'provider-keys': providerKeys,
  'provider-preferences': providerPreferences,
  'provider-usage': providerUsage,
  'seedance-video': seedanceVideo,
  'shared-folder': sharedFolder,
  'workspace-config': workspaceConfig,
  'youtube-status': youtubeStatus,
  youtube,
  'meta/accounts': metaAccounts,
  'meta/automation': metaAutomation,
  'meta/callback': metaCallback,
  'meta/connect': metaConnect,
  'meta/data-deletion-status': metaDataDeletionStatus,
  'meta/data-deletion': metaDataDeletion,
  'meta/publish-jobs': metaPublishJobs,
  'meta/publish-sweep': metaPublishSweep,
  'meta/facebook-pages': metaFacebookPages,
  'meta/facebook-publish-jobs': metaFacebookPublishJobs,
  'meta/facebook-publish-drafts': metaFacebookPublishDrafts,
};

export const config = { api: { bodyParser: { sizeLimit: '4mb' } }, maxDuration: 300 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const requested = req.query.__route;
  const route = (Array.isArray(requested) ? requested.join('/') : requested || '')
    .replace(/^\/+|\/+$/g, '');
  const routeHandler = handlers[route];
  if (!routeHandler) return res.status(404).json({ error: 'API route not found.' });
  return routeHandler(req, res);
}
