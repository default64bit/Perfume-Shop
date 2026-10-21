<script setup lang="ts">
/**
 * Locks page scrolling while `locked` is true. For overlays Reka does not lock itself (non-modal
 * popovers, the navigation menu). It joins Reka's own lock stack, so it composes with modal
 * dialogs, sheets and menus: the page unlocks only when the last lock is released.
 *
 * Reka's lock only hides the body overflow here: `<html>` reserves the scrollbar gutter
 * (`scrollbar-gutter: stable`) and the `ConfigProvider` sets `scroll-body` off, so nothing shifts.
 */
import { useBodyScrollLock } from "reka-ui";

const props = defineProps<{ locked: boolean }>();

const lock = useBodyScrollLock(props.locked);
watch(
  () => props.locked,
  (value) => (lock.value = value),
);
</script>

<template><slot /></template>
