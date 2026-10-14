<script setup lang="ts">
/** Dev mount page for shadcn primitives (task 2.3). Not linked in production nav. */
definePageMeta({ layout: false })
</script>

<template>
  <div class="min-h-dvh space-y-8 bg-background p-8 text-foreground">
    <h1 class="text-2xl font-semibold">UI kit</h1>
    <div class="flex flex-wrap gap-3">
      <Button>Primary</Button>
      <Button variant="outline">Outline</Button>
      <Button variant="destructive">Destructive</Button>
      <Badge>Badge</Badge>
      <Badge variant="success">Success</Badge>
    </div>
    <div class="max-w-sm space-y-2">
      <Label for="kit-input">Input</Label>
      <Input id="kit-input" placeholder="Uses --background / --primary tokens" />
    </div>
    <div class="flex items-center gap-4">
      <Checkbox :checked="true" />
      <Switch :checked="true" />
    </div>
    <Accordion type="single" collapsible class="max-w-md">
      <AccordionItem value="a">
        <AccordionTrigger>Accordion</AccordionTrigger>
        <AccordionContent>Mounted without errors.</AccordionContent>
      </AccordionItem>
    </Accordion>
    <Dialog>
      <DialogTrigger as-child>
        <Button variant="secondary">Open dialog</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dialog</DialogTitle>
          <DialogDescription>Reka UI dialog under imported tokens.</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
    <Toaster />
  </div>
</template>
