<script setup lang="ts">
import { IconCheck, IconChevronDown } from "@tabler/icons-vue";
import { settleSavedLanguage } from "~~/shared/saved-language";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

const { locale, setLocale } = useI18n();
const { rememberLanguage } = useScreenPreferences();
const { data, token } = useAuth();

const open = ref(false);

const options = [
  { code: "fa" as const, label: "Fa", flag: "/flags/fa.png" },
  { code: "en" as const, label: "En", flag: "/flags/en.png" },
] as const;

const selected = computed(
  () => options.find((option) => option.code === locale.value) ?? options[0],
);

let pending: ReturnType<typeof setTimeout> | undefined;

function pick(language: "fa" | "en") {
  if (language === locale.value) return;
  open.value = false;
  rememberLanguage(language);
  void setLocale(language);
  const stoppedAt = Date.now();
  const signedIn = data.value != null;
  clearTimeout(pending);
  if (!signedIn) return;
  pending = setTimeout(() => {
    void settleSavedLanguage({
      signedIn: data.value != null,
      selected: language,
      stoppedAt,
      now: Math.max(Date.now(), stoppedAt + 2000),
      save: async (selectedLanguage) => {
        if (!token.value) return;
        await $fetch("/api/auth/language", {
          method: "PUT",
          headers: { Authorization: token.value },
          body: { language: selectedLanguage },
        });
      },
    });
  }, 2000);
}

onUnmounted(() => clearTimeout(pending));
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <Button
        type="button"
        variant="outline"
        size="xs"
        class="gap-1.5 h-7 px-1.5 border-border/50 shadow-none"
      >
        <img
          :src="selected.flag"
          alt=""
          width="16"
          height="16"
          class="size-4 rounded-full"
        />
        {{ selected.label }}
        <!-- <IconChevronDown aria-hidden="true" class="size-3.5 opacity-60" /> -->
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" class="w-28 p-1">
      <div class="flex flex-col gap-0.5">
        <Button
          v-for="option in options"
          :key="option.code"
          type="button"
          variant="ghost"
          size="sm"
          class="w-full justify-start gap-2 px-2"
          :disabled="locale === option.code"
          @click="pick(option.code)"
        >
          <img
            :src="option.flag"
            alt=""
            width="16"
            height="16"
            class="size-4 rounded-full"
          />
          <span>{{ option.label }}</span>
          <IconCheck
            v-if="locale === option.code"
            aria-hidden="true"
            class="ms-auto size-4"
          />
        </Button>
      </div>
    </PopoverContent>
  </Popover>
</template>
