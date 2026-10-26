import { buildSearchSuggestions } from "../../../services/search-suggestions.service";
import { createSearchSuggestionsHandler } from "../../../services/search-suggestions.handler";

export default createSearchSuggestionsHandler((event, q) =>
  buildSearchSuggestions({ db: useDb(), q, mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl }),
);
