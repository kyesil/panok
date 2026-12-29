/** Where Panok can get its answers from. The interface and the server read the same list. */
export type PresetKind =
  /** OpenAI's Responses API: the only one where their newer models think and use tools in the same turn. */
  | "responses"
  /** Claude's Messages API. */
  | "anthropic"
  /** Chat Completions, which everybody else speaks. */
  | "chat";
export type PresetGroup = "cloud" | "local" | "custom";
export type Preset = {
  id: string; name: string; kind: PresetKind; group: PresetGroup;
  /** Empty: it has to be typed. */
  url: string;
  /** Works without a key. */
  keyless?: boolean;
  model: string;
  /** Where the key is made, or how the server is set up. */
  docs?: string;
  /** The address is the customer's own. */
  ownUrl?: boolean;
  /** Shown in an empty address field. */
  example?: string;
  note?: { tr: string; en: string };
};

const local = (id: string, name: string, port: number, docs: string, model = ""): Preset =>
  ({ id, name, kind: "chat", group: "local", url: `http://127.0.0.1:${port}/v1`, keyless: true, model, docs });

export const PRESETS: Preset[] = [
  { id: "openai", name: "OpenAI (ChatGPT)", kind: "responses", group: "cloud", url: "https://api.openai.com/v1", model: "gpt-6.1-sol", docs: "https://platform.openai.com/api-keys",
    note: { tr: "API kullanımı ChatGPT aboneliğinden ayrı ücretlendirilir. Hesapta API kredisi gerekir.", en: "API use is billed apart from a ChatGPT subscription. The account needs API credit." } },
  { id: "anthropic", name: "Anthropic (Claude)", kind: "anthropic", group: "cloud", url: "https://api.anthropic.com", model: "claude-opus-5-6", docs: "https://console.anthropic.com/settings/keys",
    note: { tr: "Claude aboneliğiyle giriş yapılamaz; anahtar gerekir. Max, Ultra ve Team planlarının aylık API kredisi Console hesabına alınıp bu anahtarla kullanılabilir.", en: "Signing in with a Claude subscription is not possible; a key is needed. The monthly API credit in Max, Ultra and Team plans can be claimed to a Console account and used with this key." } },
  { id: "openrouter", name: "OpenRouter", kind: "chat", group: "cloud", url: "https://openrouter.ai/api/v1", model: "anthropic/claude-sonnet-5.5", docs: "https://openrouter.ai/keys",
    note: { tr: "Pek çok sağlayıcının modeli tek anahtarla. Araç kullanabilen bir model seçin.", en: "Models of many providers with one key. Choose one that can use tools." } },
  { id: "huggingface", name: "Hugging Face", kind: "chat", group: "cloud", url: "https://router.huggingface.co/v1", model: "openai/gpt-oss-120b", docs: "https://huggingface.co/settings/tokens",
    note: { tr: "Inference Providers yönlendiricisi. Anahtara “Make calls to Inference Providers” izni ve hesapta kredi gerekir.", en: "The Inference Providers router. The token needs the “Make calls to Inference Providers” permission and the account needs credit." } },
  { id: "google", name: "Google Gemini", kind: "chat", group: "cloud", url: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-3.8-flash", docs: "https://aistudio.google.com/apikey" },
  { id: "mistral", name: "Mistral", kind: "chat", group: "cloud", url: "https://api.mistral.ai/v1", model: "mistral-large-latest", docs: "https://console.mistral.ai/api-keys" },
  { id: "deepseek", name: "DeepSeek", kind: "chat", group: "cloud", url: "https://api.deepseek.com", model: "deepseek-flash", docs: "https://platform.deepseek.com/api_keys" },
  { id: "groq", name: "Groq", kind: "chat", group: "cloud", url: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b", docs: "https://console.groq.com/keys" },
  { id: "xai", name: "xAI (Grok)", kind: "chat", group: "cloud", url: "https://api.x.ai/v1", model: "grok-4.7", docs: "https://console.x.ai" },
  { id: "together", name: "Together AI", kind: "chat", group: "cloud", url: "https://api.together.xyz/v1", model: "openai/gpt-oss-120b", docs: "https://api.together.ai/settings/api-keys" },
  { id: "fireworks", name: "Fireworks AI", kind: "chat", group: "cloud", url: "https://api.fireworks.ai/inference/v1", model: "accounts/fireworks/models/llama-v3p3-70b-instruct", docs: "https://fireworks.ai/account/api-keys" },
  { id: "perplexity", name: "Perplexity", kind: "chat", group: "cloud", url: "https://api.perplexity.ai", model: "sonar-pro", docs: "https://www.perplexity.ai/settings/api" },
  { id: "cerebras", name: "Cerebras", kind: "chat", group: "cloud", url: "https://api.cerebras.ai/v1", model: "gpt-oss-120b", docs: "https://cloud.cerebras.ai" },
  { id: "cohere", name: "Cohere", kind: "chat", group: "cloud", url: "https://api.cohere.ai/compatibility/v1", model: "command-a-03-2025", docs: "https://dashboard.cohere.com/api-keys" },
  { id: "azure", name: "Azure OpenAI", kind: "responses", group: "cloud", url: "", ownUrl: true, example: "https://KAYNAK.openai.azure.com", model: "", docs: "https://portal.azure.com",
    note: { tr: "Base URL kaynağınızın adresidir. Model alanına dağıtımın (deployment) adını yazın.", en: "The base URL is the address of your resource. Type the deployment's name as the model." } },
  local("ollama", "Ollama", 11434, "https://docs.ollama.com/openai", "llama3.1:8b"),
  local("lmstudio", "LM Studio", 1234, "https://lmstudio.ai/docs/developer/openai-compat"),
  local("vllm", "vLLM", 8000, "https://docs.vllm.ai/en/latest/serving/openai_compatible_server.html"),
  local("llamacpp", "llama.cpp", 8080, "https://github.com/ggml-org/llama.cpp/tree/master/tools/server"),
  local("localai", "LocalAI", 8080, "https://localai.io"),
  local("jan", "Jan", 1337, "https://jan.ai/docs"),
  local("textgen", "text-generation-webui", 5000, "https://github.com/oobabooga/text-generation-webui"),
  local("koboldcpp", "KoboldCpp", 5001, "https://github.com/LostRuins/koboldcpp"),
  local("litellm", "LiteLLM", 4000, "https://docs.litellm.ai"),
  { id: "custom", name: "OpenAI uyumlu", kind: "chat", group: "custom", url: "", ownUrl: true, example: "https://ornek.com/v1", keyless: true, model: "" },
  { id: "custom-anthropic", name: "Anthropic uyumlu", kind: "anthropic", group: "custom", url: "", ownUrl: true, example: "https://ornek.com", keyless: true, model: "" },
];
export const presetOf = (id: string) => PRESETS.find((preset) => preset.id === id);
/** What a workspace may bring a key for: fixed addresses out on the internet. Only who runs the server may name an address. */
export const WORKSPACE_PRESETS = PRESETS.filter((preset) => preset.group === "cloud" && !preset.ownUrl);

const HOME = /^(localhost|[\w-]+\.(local|internal|lan|home)|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1|[\w-]+$)/i;
/** An address as people type it: scheme and /v1 are filled in, a pasted endpoint is cut back. Null stands for the preset's own. Throws when it is no address. */
export function tidyUrl(preset: Preset, typed: string | null | undefined): string | null {
  const text = typed?.trim();
  if (!text) return null;
  const host = text.replace(/^https?:\/\//i, "").split(/[/:]/)[0]!;
  const url = new URL(/^https?:\/\//i.test(text) ? text : `${HOME.test(host) ? "http" : "https"}://${text}`);
  if (url.username || url.password) throw new Error("No sign-in details in an address");
  let path = url.pathname.replace(/\/+$/, "").replace(/\/(chat\/completions|responses|messages|models)$/, "");
  const own = preset.url && new URL(preset.url);
  // Claude's client adds /v1 itself.
  if (preset.kind === "anthropic") path = path.replace(/\/v1$/, "");
  else if (!path) path = own && own.origin === url.origin ? own.pathname.replace(/\/+$/, "") : preset.id === "azure" ? "/openai/v1" : "/v1";
  const full = url.origin + path;
  return full === preset.url ? null : full;
}
