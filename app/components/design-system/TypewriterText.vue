<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";

// Text that retypes itself when it changes: the old text is erased, then the new one is typed, one
// character at a time, with a blinking caret (CSS only, so the text content stays clean). The server
// render and users who prefer reduced motion get the final text immediately. Characters are stepped by code point so Persian letters are not split.
const props = withDefaults(defineProps<{ text: string; eraseMs?: number; typeMs?: number }>(), { eraseMs: 12, typeMs: 28 });

const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
const shown = ref(props.text);
const typing = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

// One self-correcting loop: every tick compares what is shown with the *latest* target. If the shown
// text is not a prefix of the target a character is erased, otherwise the next one is typed, so a
// target that changes mid-animation just redirects the loop and nothing can restart or ping-pong.
function tick() {
  const goal = Array.from(props.text);
  const current = Array.from(shown.value);
  const aligned = current.length <= goal.length && current.every((char, i) => char === goal[i]);
  if (aligned && current.length === goal.length) {
    typing.value = false;
    timer = undefined;
    return;
  }
  if (aligned) {
    shown.value = goal.slice(0, current.length + 1).join("");
    timer = setTimeout(tick, props.typeMs);
  } else {
    shown.value = current.slice(0, -1).join("");
    timer = setTimeout(tick, props.eraseMs);
  }
}

function retarget() {
  if (reduced.value) {
    clearTimeout(timer);
    timer = undefined;
    shown.value = props.text;
    typing.value = false;
    return;
  }
  typing.value = true;
  if (timer === undefined) tick();
}

watch(() => props.text, retarget);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <span data-slot="typewriter-text" :data-typing="typing || undefined" class="data-typing:after:animate-pulse data-typing:after:font-light data-typing:after:content-['|']">{{ shown }}</span>
</template>
