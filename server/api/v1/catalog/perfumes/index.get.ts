import { listPerfumes } from "../../../../services/catalog-list.service";
import { createCatalogListHandler } from "../../../../services/catalog-list.handler";

export default createCatalogListHandler((event, { query, cursor }) =>
  listPerfumes({ db: useDb(), mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl, query, cursor }),
);
