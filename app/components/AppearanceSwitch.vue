<script setup lang="ts">
import { IconMoon, IconSun } from "@tabler/icons-vue";
import { useScreenPreferences } from "~/composables/useScreenPreferences";

const { screen, rememberAppearance } = useScreenPreferences();

function pick(dark: boolean) {
  rememberAppearance(dark ? "dark" : "light");
}
</script>

<template>
  <span
    class="inline-grid h-7 w-12 shrink-0 place-items-center transition-[width,height] duration-200 ease-linear motion-reduce:transition-none [grid-template-columns:minmax(0,1fr)] group-data-[collapsible=icon]:h-12 group-data-[collapsible=icon]:w-7"
  >
    <Switch
      :model-value="screen.appearance === 'dark'"
      class="relative h-7 w-12 origin-center duration-200! ease-linear! motion-reduce:transition-none! rtl:[--appearance-switch-turn:-90deg] group-data-[collapsible=icon]:[rotate:var(--appearance-switch-turn,90deg)] dark:data-[state=checked]:bg-muted **:data-[slot=switch-thumb]:absolute **:data-[slot=switch-thumb]:top-0.5 **:data-[slot=switch-thumb]:inset-s-0.5 **:data-[slot=switch-thumb]:size-5.5 **:data-[slot=switch-thumb]:translate-x-0! **:data-[slot=switch-thumb]:data-[state=checked]:inset-s-auto **:data-[slot=switch-thumb]:data-[state=checked]:inset-e-0.5 dark:**:data-[slot=switch-thumb]:bg-background! dark:**:data-[slot=switch-thumb]:data-[state=checked]:bg-background! dark:**:data-[slot=switch-thumb]:data-[state=unchecked]:bg-background!"
      @update:model-value="pick"
    >
      <span
        class="pointer-events-none absolute inset-0 mx-0.5 z-10 grid grid-cols-2 place-items-center text-foreground"
      >
        <IconSun
          role="img"
          aria-label="Sun"
          :size="14"
          class="origin-center transition-[rotate] duration-200 ease-linear motion-reduce:transition-none rtl:[--appearance-icon-turn:90deg] group-data-[collapsible=icon]:[rotate:var(--appearance-icon-turn,-90deg)]"
        />
        <IconMoon
          role="img"
          aria-label="Moon"
          :size="14"
          class="origin-center transition-[rotate] duration-200 ease-linear motion-reduce:transition-none rtl:[--appearance-icon-turn:90deg] group-data-[collapsible=icon]:[rotate:var(--appearance-icon-turn,-90deg)]"
        />
      </span>
    </Switch>
  </span>
</template>
