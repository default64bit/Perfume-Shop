<script setup lang="ts">
import BlogPerfumeCard from "~/components/shop/blog/BlogPerfumeCard.vue";
import type { Locale } from "~~/shared/constants/database-enums";
import type { BlogBodyDoc, BlogInlineTextNode } from "~~/shared/schemas/blog-body";
import type { PublicBlogMediaEntry } from "~~/shared/schemas/blog-public";
import type { PerfumeCard } from "~~/shared/schemas/perfume-card";
import { groupInlineRuns, resolveInlineLink, type StyledTextRun } from "~~/shared/utils/blog-body-runs";

// Native Vue ProseMirror JSON AST renderer for public Blog Articles (ADR-0035, zero `v-html`).
// Adjacent text runs sharing an identical link mark group into one `<a>`/`<NuxtLink>`; archived/draft
// perfume links degrade to plain text; archived/draft perfume cards are omitted silently.
const props = defineProps<{
  body: BlogBodyDoc;
  media: Record<string, PublicBlogMediaEntry>;
  perfumes: Record<string, PerfumeCard>;
  locale: Locale;
}>();

const runsOf = (content: readonly BlogInlineTextNode[] | undefined) => groupInlineRuns(content);
const linkOf = (attrs: Parameters<typeof resolveInlineLink>[0]) =>
  resolveInlineLink(attrs, props.locale, props.perfumes);

const runTag = (run: StyledTextRun) => (run.bold && run.italic ? "strong-em" : run.bold ? "strong" : run.italic ? "em" : "plain");
</script>

<template>
  <div data-slot="blog-body" class="text-shop-ink flex flex-col gap-5 text-base leading-8 sm:text-[17px]">
    <template v-for="(node, index) in body.content" :key="index">
      <h2
        v-if="node.type === 'heading' && node.attrs.level === 2"
        class="text-shop-ink mt-6 text-2xl leading-snug font-semibold tracking-tight"
      >
        <template v-for="(child, childIdx) in node.content ?? []" :key="childIdx">{{ child.text }}</template>
      </h2>

      <h3
        v-else-if="node.type === 'heading' && node.attrs.level === 3"
        class="text-shop-ink mt-4 text-xl leading-snug font-semibold"
      >
        <template v-for="(child, childIdx) in node.content ?? []" :key="childIdx">{{ child.text }}</template>
      </h3>

      <p v-else-if="node.type === 'paragraph'" class="text-shop-ink/90">
        <template v-for="(seg, segIdx) in runsOf(node.content)" :key="segIdx">
          <template v-if="seg.type === 'text'">
            <strong v-if="runTag(seg.run) === 'strong-em'"><em>{{ seg.run.text }}</em></strong>
            <strong v-else-if="runTag(seg.run) === 'strong'">{{ seg.run.text }}</strong>
            <em v-else-if="runTag(seg.run) === 'em'">{{ seg.run.text }}</em>
            <template v-else>{{ seg.run.text }}</template>
          </template>
          <template v-else>
            <NuxtLink
              v-if="linkOf(seg.attrs)?.kind === 'internal'"
              :to="(linkOf(seg.attrs) as { kind: 'internal'; to: string }).to"
              class="text-shop-ink decoration-shop-ink/40 hover:decoration-shop-ink underline underline-offset-4 transition-colors"
            >
              <template v-for="(run, rIdx) in seg.runs" :key="rIdx">
                <strong v-if="runTag(run) === 'strong-em'"><em>{{ run.text }}</em></strong>
                <strong v-else-if="runTag(run) === 'strong'">{{ run.text }}</strong>
                <em v-else-if="runTag(run) === 'em'">{{ run.text }}</em>
                <template v-else>{{ run.text }}</template>
              </template>
            </NuxtLink>
            <a
              v-else-if="linkOf(seg.attrs)?.kind === 'external'"
              :href="(linkOf(seg.attrs) as { kind: 'external'; href: string }).href"
              rel="noopener noreferrer"
              class="text-shop-ink decoration-shop-ink/40 hover:decoration-shop-ink underline underline-offset-4 transition-colors"
            >
              <template v-for="(run, rIdx) in seg.runs" :key="rIdx">
                <strong v-if="runTag(run) === 'strong-em'"><em>{{ run.text }}</em></strong>
                <strong v-else-if="runTag(run) === 'strong'">{{ run.text }}</strong>
                <em v-else-if="runTag(run) === 'em'">{{ run.text }}</em>
                <template v-else>{{ run.text }}</template>
              </template>
            </a>
            <template v-else>
              <template v-for="(run, rIdx) in seg.runs" :key="rIdx">
                <strong v-if="runTag(run) === 'strong-em'"><em>{{ run.text }}</em></strong>
                <strong v-else-if="runTag(run) === 'strong'">{{ run.text }}</strong>
                <em v-else-if="runTag(run) === 'em'">{{ run.text }}</em>
                <template v-else>{{ run.text }}</template>
              </template>
            </template>
          </template>
        </template>
      </p>

      <ul v-else-if="node.type === 'bulletList'" class="text-shop-ink/90 flex list-disc flex-col gap-2 ps-6">
        <li v-for="(item, itemIdx) in node.content" :key="itemIdx">
          <p v-for="(para, pIdx) in item.content" :key="pIdx">
            <template v-for="(seg, segIdx) in runsOf(para.content)" :key="segIdx">
              <template v-if="seg.type === 'text'">
                <strong v-if="runTag(seg.run) === 'strong-em'"><em>{{ seg.run.text }}</em></strong>
                <strong v-else-if="runTag(seg.run) === 'strong'">{{ seg.run.text }}</strong>
                <em v-else-if="runTag(seg.run) === 'em'">{{ seg.run.text }}</em>
                <template v-else>{{ seg.run.text }}</template>
              </template>
              <template v-else>
                <NuxtLink
                  v-if="linkOf(seg.attrs)?.kind === 'internal'"
                  :to="(linkOf(seg.attrs) as { kind: 'internal'; to: string }).to"
                  class="text-shop-ink decoration-shop-ink/40 hover:decoration-shop-ink underline underline-offset-4 transition-colors"
                >
                  <template v-for="(run, rIdx) in seg.runs" :key="rIdx">
                    <strong v-if="runTag(run) === 'strong-em'"><em>{{ run.text }}</em></strong>
                    <strong v-else-if="runTag(run) === 'strong'">{{ run.text }}</strong>
                    <em v-else-if="runTag(run) === 'em'">{{ run.text }}</em>
                    <template v-else>{{ run.text }}</template>
                  </template>
                </NuxtLink>
                <a
                  v-else-if="linkOf(seg.attrs)?.kind === 'external'"
                  :href="(linkOf(seg.attrs) as { kind: 'external'; href: string }).href"
                  rel="noopener noreferrer"
                  class="text-shop-ink decoration-shop-ink/40 hover:decoration-shop-ink underline underline-offset-4 transition-colors"
                >
                  <template v-for="(run, rIdx) in seg.runs" :key="rIdx">
                    <strong v-if="runTag(run) === 'strong-em'"><em>{{ run.text }}</em></strong>
                    <strong v-else-if="runTag(run) === 'strong'">{{ run.text }}</strong>
                    <em v-else-if="runTag(run) === 'em'">{{ run.text }}</em>
                    <template v-else>{{ run.text }}</template>
                  </template>
                </a>
                <template v-else>
                  <template v-for="(run, rIdx) in seg.runs" :key="rIdx">
                    <strong v-if="runTag(run) === 'strong-em'"><em>{{ run.text }}</em></strong>
                    <strong v-else-if="runTag(run) === 'strong'">{{ run.text }}</strong>
                    <em v-else-if="runTag(run) === 'em'">{{ run.text }}</em>
                    <template v-else>{{ run.text }}</template>
                  </template>
                </template>
              </template>
            </template>
          </p>
        </li>
      </ul>

      <ol v-else-if="node.type === 'orderedList'" class="text-shop-ink/90 flex list-decimal flex-col gap-2 ps-6">
        <li v-for="(item, itemIdx) in node.content" :key="itemIdx">
          <p v-for="(para, pIdx) in item.content" :key="pIdx">
            <template v-for="(seg, segIdx) in runsOf(para.content)" :key="segIdx">
              <template v-if="seg.type === 'text'">
                <strong v-if="runTag(seg.run) === 'strong-em'"><em>{{ seg.run.text }}</em></strong>
                <strong v-else-if="runTag(seg.run) === 'strong'">{{ seg.run.text }}</strong>
                <em v-else-if="runTag(seg.run) === 'em'">{{ seg.run.text }}</em>
                <template v-else>{{ seg.run.text }}</template>
              </template>
              <template v-else>
                <NuxtLink
                  v-if="linkOf(seg.attrs)?.kind === 'internal'"
                  :to="(linkOf(seg.attrs) as { kind: 'internal'; to: string }).to"
                  class="text-shop-ink decoration-shop-ink/40 hover:decoration-shop-ink underline underline-offset-4 transition-colors"
                >
                  <template v-for="(run, rIdx) in seg.runs" :key="rIdx">
                    <strong v-if="runTag(run) === 'strong-em'"><em>{{ run.text }}</em></strong>
                    <strong v-else-if="runTag(run) === 'strong'">{{ run.text }}</strong>
                    <em v-else-if="runTag(run) === 'em'">{{ run.text }}</em>
                    <template v-else>{{ run.text }}</template>
                  </template>
                </NuxtLink>
                <a
                  v-else-if="linkOf(seg.attrs)?.kind === 'external'"
                  :href="(linkOf(seg.attrs) as { kind: 'external'; href: string }).href"
                  rel="noopener noreferrer"
                  class="text-shop-ink decoration-shop-ink/40 hover:decoration-shop-ink underline underline-offset-4 transition-colors"
                >
                  <template v-for="(run, rIdx) in seg.runs" :key="rIdx">
                    <strong v-if="runTag(run) === 'strong-em'"><em>{{ run.text }}</em></strong>
                    <strong v-else-if="runTag(run) === 'strong'">{{ run.text }}</strong>
                    <em v-else-if="runTag(run) === 'em'">{{ run.text }}</em>
                    <template v-else>{{ run.text }}</template>
                  </template>
                </a>
                <template v-else>
                  <template v-for="(run, rIdx) in seg.runs" :key="rIdx">
                    <strong v-if="runTag(run) === 'strong-em'"><em>{{ run.text }}</em></strong>
                    <strong v-else-if="runTag(run) === 'strong'">{{ run.text }}</strong>
                    <em v-else-if="runTag(run) === 'em'">{{ run.text }}</em>
                    <template v-else>{{ run.text }}</template>
                  </template>
                </template>
              </template>
            </template>
          </p>
        </li>
      </ol>

      <blockquote
        v-else-if="node.type === 'blockquote'"
        class="bg-shop-soft border-shop-ink/30 rounded-e-shop-card text-shop-ink/90 my-2 flex flex-col gap-3 border-s-4 px-5 py-4 italic"
      >
        <p v-for="(para, pIdx) in node.content" :key="pIdx">
          <template v-for="(seg, segIdx) in runsOf(para.content)" :key="segIdx">
            <template v-if="seg.type === 'text'">
              <strong v-if="runTag(seg.run) === 'strong-em'"><em>{{ seg.run.text }}</em></strong>
              <strong v-else-if="runTag(seg.run) === 'strong'">{{ seg.run.text }}</strong>
              <em v-else-if="runTag(seg.run) === 'em'">{{ seg.run.text }}</em>
              <template v-else>{{ seg.run.text }}</template>
            </template>
            <template v-else>
              <NuxtLink
                v-if="linkOf(seg.attrs)?.kind === 'internal'"
                :to="(linkOf(seg.attrs) as { kind: 'internal'; to: string }).to"
                class="text-shop-ink decoration-shop-ink/40 hover:decoration-shop-ink underline underline-offset-4 transition-colors"
              >
                <template v-for="(run, rIdx) in seg.runs" :key="rIdx">
                  <strong v-if="runTag(run) === 'strong-em'"><em>{{ run.text }}</em></strong>
                  <strong v-else-if="runTag(run) === 'strong'">{{ run.text }}</strong>
                  <em v-else-if="runTag(run) === 'em'">{{ run.text }}</em>
                  <template v-else>{{ run.text }}</template>
                </template>
              </NuxtLink>
              <a
                v-else-if="linkOf(seg.attrs)?.kind === 'external'"
                :href="(linkOf(seg.attrs) as { kind: 'external'; href: string }).href"
                rel="noopener noreferrer"
                class="text-shop-ink decoration-shop-ink/40 hover:decoration-shop-ink underline underline-offset-4 transition-colors"
              >
                <template v-for="(run, rIdx) in seg.runs" :key="rIdx">
                  <strong v-if="runTag(run) === 'strong-em'"><em>{{ run.text }}</em></strong>
                  <strong v-else-if="runTag(run) === 'strong'">{{ run.text }}</strong>
                  <em v-else-if="runTag(run) === 'em'">{{ run.text }}</em>
                  <template v-else>{{ run.text }}</template>
                </template>
              </a>
              <template v-else>
                <template v-for="(run, rIdx) in seg.runs" :key="rIdx">
                  <strong v-if="runTag(run) === 'strong-em'"><em>{{ run.text }}</em></strong>
                  <strong v-else-if="runTag(run) === 'strong'">{{ run.text }}</strong>
                  <em v-else-if="runTag(run) === 'em'">{{ run.text }}</em>
                  <template v-else>{{ run.text }}</template>
                </template>
              </template>
            </template>
          </template>
        </p>
      </blockquote>

      <figure v-else-if="node.type === 'articleImage' && media[node.attrs.mediaObjectId]" class="my-4 flex flex-col gap-2">
        <div class="bg-shop-soft rounded-shop-card overflow-hidden">
          <NuxtImg
            :src="media[node.attrs.mediaObjectId]!.url"
            :alt="node.attrs.alt"
            :width="media[node.attrs.mediaObjectId]!.width"
            :height="media[node.attrs.mediaObjectId]!.height"
            loading="lazy"
            sizes="sm:100vw md:680px"
            class="h-auto w-full object-cover"
          />
        </div>
        <figcaption v-if="node.attrs.caption" class="text-shop-muted text-center text-sm">
          {{ node.attrs.caption }}
        </figcaption>
      </figure>

      <BlogPerfumeCard
        v-else-if="node.type === 'perfumeCard' && perfumes[node.attrs.perfumeId]"
        :perfume="perfumes[node.attrs.perfumeId]!"
      />
    </template>
  </div>
</template>
