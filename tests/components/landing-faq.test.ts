import { afterEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import LandingFaq from "~/components/shop/LandingFaq.vue";

const entry = (n: number, answer = `Answer ${n}`) => ({
  id: `f-${n}`,
  question: { fa: `پرسش ${n}`, en: `Question ${n}` },
  answer: { fa: `پاسخ ${n}`, en: answer },
});

const mounted: { unmount: () => void }[] = [];
async function mount(entries: ReturnType<typeof entry>[], route = "/") {
  const wrapper = await mountSuspended(LandingFaq, { props: { entries }, route, attachTo: document.body });
  mounted.push(wrapper);
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 20));
  return wrapper;
}
const triggers = (w: Awaited<ReturnType<typeof mount>>) => w.findAll('[data-slot="accordion-trigger"]');

describe("landing FAQ section", () => {
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("renders nothing at all when there are no entries: no anchor, heading or spacing", async () => {
    const wrapper = await mount([]);
    expect(wrapper.find("section").exists()).toBe(false);
    expect(wrapper.find("#faq").exists()).toBe(false);
    expect(wrapper.text()).toBe("");
  });

  it("is the #faq anchor with a header-height scroll margin and a focusable heading", async () => {
    const wrapper = await mount([entry(1)]);
    const section = wrapper.find("#faq");
    expect(section.exists()).toBe(true);
    expect(section.classes()).toContain("scroll-mt-21.75");
    const heading = wrapper.find("h2");
    expect(heading.text()).toBe("پرسش‌ها");
    expect(heading.attributes("tabindex")).toBe("-1");
  });

  it("shows entries in order in the viewer's locale", async () => {
    const fa = await mount([entry(1), entry(2)]);
    expect(triggers(fa).map((t) => t.text())).toEqual(["پرسش 1", "پرسش 2"]);
    mounted.splice(0).forEach((w) => w.unmount());
    const en = await mount([entry(1), entry(2)], "/en");
    expect(triggers(en).map((t) => t.text())).toEqual(["Question 1", "Question 2"]);
    expect(en.find("h2").text()).toBe("Questions");
  });

  it("opens the first item by default, allows only one open at a time, and can collapse the open one", async () => {
    const wrapper = await mount([entry(1), entry(2), entry(3)]);
    const state = () => triggers(wrapper).map((t) => t.attributes("aria-expanded"));
    expect(state()).toEqual(["true", "false", "false"]);
    await triggers(wrapper)[1]!.trigger("click");
    expect(state()).toEqual(["false", "true", "false"]);
    await triggers(wrapper)[1]!.trigger("click");
    expect(state()).toEqual(["false", "false", "false"]);
  });

  it("keeps every answer in the document (crawlable and server-rendered) while only the open one is visible", async () => {
    const wrapper = await mount([entry(1), entry(2), entry(3)]);
    const answers = wrapper.findAll('[data-slot="faq-answer"]');
    expect(answers).toHaveLength(3);
    const states = answers.map((a) => a.element.closest('[data-slot="accordion-content"]')!.getAttribute("data-state"));
    expect(states).toEqual(["open", "closed", "closed"]);
  });

  it("renders answers as plain text with line breaks preserved and never as markup", async () => {
    const wrapper = await mount([entry(1, "<b>bold</b> <script>alert(1)</script>\nsecond line")], "/en");
    const answer = wrapper.find('[data-slot="faq-answer"]');
    expect(answer.text()).toContain("<b>bold</b>");
    expect(answer.text()).toContain("<script>alert(1)</script>");
    expect(answer.find("b").exists()).toBe(false);
    expect(answer.find("script").exists()).toBe(false);
    expect(answer.classes()).toContain("whitespace-pre-line");
  });

  it("moves focus to the FAQ heading when the page is opened on #faq", async () => {
    const wrapper = await mount([entry(1)], "/#faq");
    expect(document.activeElement).toBe(wrapper.find("h2").element);
  });

  it("does not steal focus when there is no #faq hash", async () => {
    const wrapper = await mount([entry(1)]);
    expect(document.activeElement).not.toBe(wrapper.find("h2").element);
  });
});
