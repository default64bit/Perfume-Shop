<script setup lang="ts">
import type { Component, HTMLAttributes } from "vue";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { cn } from "@/lib/utils";
import type { PanelCrumb } from "./panel-nav";

const props = defineProps<{
  crumbs: PanelCrumb[];
  title?: string;
  icon?: Component;
  class?: HTMLAttributes["class"];
}>();
</script>

<template>
  <div :class="cn('flex w-full flex-col gap-4', props.class)">
    <Breadcrumb>
      <BreadcrumbList>
        <template
          v-for="(crumb, index) in crumbs"
          :key="`${crumb.label}-${index}`"
        >
          <BreadcrumbItem>
            <BreadcrumbPage v-if="index === crumbs.length - 1">
              {{ crumb.label }}
            </BreadcrumbPage>
            <BreadcrumbLink v-else-if="crumb.to" as-child>
              <NuxtLink :to="crumb.to">{{ crumb.label }}</NuxtLink>
            </BreadcrumbLink>
            <span v-else>{{ crumb.label }}</span>
          </BreadcrumbItem>
          <BreadcrumbSeparator v-if="index < crumbs.length - 1" />
        </template>
      </BreadcrumbList>
    </Breadcrumb>
    <div v-if="title" class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex min-w-0 items-center gap-2">
        <component
          :is="icon"
          v-if="icon"
          class="size-6 shrink-0"
          aria-hidden="true"
        />
        <h1 class="text-2xl font-semibold tracking-tight">
          {{ title }}
        </h1>
      </div>
      <div v-if="$slots.actions" class="flex shrink-0 items-center gap-2">
        <slot name="actions" />
      </div>
    </div>
    <div
      v-if="$slots.toolbar"
      class="flex flex-wrap items-center justify-between gap-3"
    >
      <slot name="toolbar" />
    </div>
    <slot />
  </div>
</template>
