import { useLocale } from '../i18n/LocaleProvider';
import { isLocalWorkspace } from '../lib/config/runtimeConfig';
import { ProviderRouteControl } from './ProviderRouteControl';

const MODELS: Record<string,string> = {
  'gpt-image-2.5-sunburst':'GPT Image 2.5', 'gemini-3-pro-image-preview':'Nano Banana Pro', 'gemini-nano-banana-2.1':'Nano Banana 2.1',
  'anthropic/claude-opus-5.5':'Claude Opus 5.5', 'gpt-6.1-sol':'GPT-6.1 Sol', 'gemini-3.8-flash':'Gemini 3.8 Flash · text / video analysis',
  'seedance-2.0':'Seedance 2.0', 'seedance-2.5':'Seedance 2.5', 'minimax-h3':'MiniMax H3 Max',
};

export function ProviderRoutingSettings() {
  const { t: __bsT } = useLocale();
  return <section className="space-y-4 border-t border-white/10 pt-5" aria-labelledby="provider-routing-title">
    <div><h3 id="provider-routing-title" className="font-semibold">{__bsT("Provider routing")}</h3>
      <p className="mt-2 text-xs leading-relaxed text-gray-400">{__bsT("Add only the keys you need. Auto uses the first configured provider shown for each model. Claude Opus 5.5 can also use Hermes when your administrator has enabled it; select Hermes here or leave Auto to use any configured route. A running request keeps its provider and is never resubmitted to a different service. Route preferences are saved") + " "}{isLocalWorkspace() ? __bsT("on this computer") : __bsT("with your account in the web workspace")}.</p></div>
    {Object.keys(MODELS).map(model => <div key={model}><p className="mb-1.5 text-sm text-gray-200">{MODELS[model]}</p><ProviderRouteControl model={model} showError={false} /></div>)}
    <p className="text-xs leading-relaxed text-gray-500">{__bsT("fal.ai covers image/video models; Enhance and Brainstorm require OpenRouter, Anthropic, OpenAI or Gemini. YouTube lookup uses a separate YouTube Data API key. H3 Max requires fal.ai. Seedance 2.5 Relaxed is an EvoLink option; other routes use standard Seedance 2.5. In the desktop app, GPT Image 2.5 can also use your ChatGPT plan through the Codex CLI after") + " "}<code>{__bsT("codex login")}</code>{__bsT(", with no API key.")}</p>
  </section>;
}
