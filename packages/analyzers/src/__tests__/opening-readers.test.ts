import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  hasOpeningReader,
  OPENING_LANGUAGES,
  openingDefinition,
  readOpeningSentence,
  resolveConversionMarkup,
  sameCharacterPairs,
  withoutFileEmbeds,
} from "../opening-readers.js";
import { sameWording } from "../wording.js";

// Current leads of other editions, fetched on 8 December 2026 with index.php's raw action.
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const read = (lead: string, title: string, lang: string) => openingDefinition(withoutFileEmbeds(lead), title, { lang });
const b = (s: string) => `'''${s}'''`;

describe("Hebrew", () => {
  it("reads the definition after הוא/היא, the subject named first", () => {
    const lead =
      "{{פירוש נוסף}}\n'''פלוטו''' (שם רשמי: 134340 פלוטו) הוא כוכב לכת ננסי בחגורת קויפר. הוא התגלה ב-1930.";
    expect(read(lead, "פלוטו", "he")).toEqual({
      sentence: "פלוטו (שם רשמי: 134340 פלוטו) הוא כוכב לכת ננסי בחגורת קויפר.",
      head: "כוכב לכת ננסי בחגורת קויפר",
    });
  });

  it("finds the subject with a prefix and through vowel points", () => {
    const lead = "'''הָאָנַרְכִיזְם''' הוא מושג כללי המתייחס למגוון פילוסופיות פוליטיות. אחרים חולקים.";
    expect(read(lead, "אנרכיזם", "he")?.head).toBe("מושג כללי המתייחס למגוון פילוסופיות פוליטיות");
  });

  it("ends the sentence at a stop with no capital after it", () => {
    const lead = "'''שמרנות''' היא פילוסופיה פוליטית. שמרנים נוטים להעדיף מוסדות.";
    expect(read(lead, "שמרנות", "he")?.sentence).toBe("שמרנות היא פילוסופיה פוליטית.");
  });

  it("does not take a first sentence that never names the subject", () => {
    const lead = "רבים משתמשים במושג כדי לתאר אי-סדר, והוא נפוץ מאוד בשפה המדוברת.";
    expect(read(lead, "אנרכיזם", "he")).toBeNull();
  });
});

describe("Arabic", () => {
  it("reads the definition after هي/هو, across an alternative name and a gloss", () => {
    const lead =
      "'''اللاسلطوية''' أو '''الأناركية''' (بالإنجليزية: Anarchism)‏ هي فلسفة سياسية تدعو إلى مجتمعات ذاتية الحكم. وتعتبر الدولة ضارة.";
    const def = read(lead, "لاسلطوية", "ar");
    expect(def?.sentence).toBe(
      "اللاسلطوية أو الأناركية (بالإنجليزية: Anarchism)‏ هي فلسفة سياسية تدعو إلى مجتمعات ذاتية الحكم.",
    );
    expect(def?.head).toBe("فلسفة سياسية تدعو إلى مجتمعات ذاتية الحكم");
  });

  it("matches the subject and the copula whatever the vowel marks and hamza", () => {
    const lead = "'''الشُّيُوعِيَّة''' هِيَ أيديولوجية فلسفية واجتماعية وسياسية واقتصادية.";
    expect(read(lead, "شيوعية", "ar")?.head).toBe("أيديولوجية فلسفية واجتماعية وسياسية واقتصادية");
  });
});

describe("Chinese", () => {
  it("reads the definition after 是, not the 为 of an alternative name", () => {
    const lead =
      "{{Infobox|a=b}}\n'''无政府主义'''（{{lang-en|Anarchism}}），又译为'''安那其主义'''，是一种政治哲学和政治运动。它反对一切统治。";
    expect(read(lead, "无政府主义", "zh")).toEqual({
      sentence: "无政府主义，又译为安那其主义，是一种政治哲学和政治运动。",
      head: "一种政治哲学和政治运动",
    });
  });

  it("resolves conversion markup to its first form", () => {
    expect(resolveConversionMarkup("是一種-{zh-hans:意识形态;zh-hant:意識形態}-，-{Pluto}-")).toBe(
      "是一種意识形态，Pluto",
    );
    expect(read("'''共產主義'''是一種-{zh-hans:意识形态;zh-hant:意識形態}-。", "共產主義", "zh")?.head).toBe(
      "一種意识形态",
    );
  });

  it("compares heads by shared character pairs, and sameWording does too for zh and ja", () => {
    expect(sameCharacterPairs("一种政治哲学和政治运动", "一种政治哲学和政治运动")).toBe(true);
    expect(sameCharacterPairs("一种政治哲学和政治运动", "一种政治哲学")).toBe(false);
    expect(sameWording("一种政治哲学和政治运动", "一种政治哲学和政治运动。", { lang: "zh" })).toBe(true);
    expect(sameWording("一种政治哲学和政治运动", "一种政治哲学", { lang: "zh" })).toBe(false);
    // Without the language, a phrase with no spaces is one word, compared whole.
    expect(sameWording("一种政治哲学和政治运动", "一种政治哲学和政治运动。")).toBe(true);
  });

  it("reads a head without a title as any sentence with a copula", () => {
    expect(readOpeningSentence("冥王星是矮行星。", { lang: "zh" })?.head).toBe("矮行星");
  });
});

describe("Japanese", () => {
  it("reads the definition after とは or は, without the closing である", () => {
    expect(
      read(
        "'''アナキズム'''（{{lang-en-short|anarchism}}）とは、国家や権力の廃止を目指す思想である。",
        "アナキズム",
        "ja",
      )?.head,
    ).toBe("国家や権力の廃止を目指す思想");
    const pluto = read(
      "'''冥王星'''（めいおうせい、134340 Pluto）は、太陽系外縁天体の一つで、準惑星である。",
      "冥王星",
      "ja",
    );
    expect(pluto?.head).toBe("太陽系外縁天体の一つで準惑星");
    expect(pluto?.sentence).toBe("冥王星（めいおうせい、134340 Pluto）は、太陽系外縁天体の一つで、準惑星である。");
  });

  it("keeps voicing marks, so で stays で", () => {
    expect(read("'''保守主義'''とは、伝統を重んじる思想である。", "保守主義", "ja")?.head).toBe("伝統を重んじる思想");
  });
});

describe("Persian and Turkish: the copula comes last", () => {
  it("a Persian opening's head is what stands between the subject and its first copula, before any relative clause", () => {
    const d = read(
      `${b("صهیونیسم")} (به عبری: צִיּוֹנוּת) جنبشی ملی‌گرایانه و سیاسی یهودی است که در اواخر قرن نوزدهم در اروپا پدید آمد. این جنبش خواستار تشکیل دولت بود.`,
      "صهیونیسم",
      "fa",
    );
    expect(d?.sentence.endsWith("در اروپا پدید آمد.")).toBe(true);
    expect(d?.head).toBe("جنبشی ملیگرایانه و سیاسی یهودی");
  });

  it("a comma inside the phrase keeps it whole, and another name after یا is the subject's", () => {
    expect(
      read(
        `${b("صهیونیسم")} یک جنبش قومی‌گرا، و سیاسی است که خواستار بازگشت همهٔ یهودیان به سرزمین مادری آنها می‌باشد. متن بیشتر.`,
        "صهیونیسم",
        "fa",
      )?.head,
    ).toBe("یک جنبش قومیگرا و سیاسی");
    expect(
      read(
        `${b("آنارشیسم")} یا ${b("دولت‌ستیزی")} یک فلسفه سیاسی است که هرگونه اقتدار را رد می‌کند. آنارشیست‌ها خواهان جامعه بی‌دولت هستند.`,
        "آنارشیسم",
        "fa",
      )?.head,
    ).toBe("یک فلسفه سیاسی");
  });

  it("a Turkish opening runs to the copular suffix; a sentence doesn't end at an ordinal's full stop", () => {
    const d = read(
      `${b("Siyonizm")}, 19. yüzyılın sonlarında Avrupa'da ortaya çıkan ve Filistin'de bir Yahudi devleti kurmayı amaçlayan milliyetçi bir harekettir. Hareket büyüdü.`,
      "Siyonizm",
      "tr",
    );
    expect(d?.sentence.startsWith("Siyonizm, 19. yüzyılın")).toBe(true);
    expect(d?.head.endsWith("milliyetçi bir hareket")).toBe(true);
    expect(
      read(
        `${b("Anarşizm")} veya ${b("Anarşi")}, otoriteyi reddeden ve devletsiz toplumları savunan siyasi bir felsefedir. Akım eskidir.`,
        "Anarşizm",
        "tr",
      )?.head,
    ).toBe("otoriteyi reddeden ve devletsiz toplumları savunan siyasi bir felsefe");
  });

  it("a Turkish verb whose ending looks like the copula isn't one", () => {
    expect(
      read(
        `${b("Siyonizm")} etimolojik olarak Kudüs civarındaki bir dağ olan Sion Dağı'ndan gelmektedir. Başka cümle burada.`,
        "Siyonizm",
        "tr",
      ),
    ).toBeNull();
    expect(
      read(
        `${b("Siyonizm")} 1897 yılında Basel'de resmen kurulmuştur ve büyümüştür. Başka cümle burada.`,
        "Siyonizm",
        "tr",
      ),
    ).toBeNull();
  });
});

describe("real leads", () => {
  it("reads each edition's current lead as checked by eye", () => {
    expect(read(fixture("fa-zionism-lead.wiki"), "صهیونیسم", "fa")?.head).toBe("یک جنبش ملیگرایی قومی");
    expect(read(fixture("tr-zionism-lead.wiki"), "Siyonizm", "tr")?.head).toMatch(/ideolojik fikir hareketi$/);
    expect(read(fixture("he-pluto-lead.wiki"), "פלוטו", "he")?.head).toMatch(/^גוף טרנס/);
    expect(read(fixture("ar-liberalism-lead.wiki"), "ليبرالية", "ar")?.head).toBe(
      "فلسفة سياسية أو رأي سائد تأسست على أفكار الحرية والمساواة",
    );
    expect(read(fixture("zh-anarchism-lead.wiki"), "无政府主义", "zh")?.head).toMatch(/^一种政治理念及運動/);
    expect(read(fixture("ja-fascism-lead.wiki"), "ファシズム", "ja")?.head).toMatch(/^イタリアのベニート/);
  });
});

describe("the editions", () => {
  it("reads six, and nothing for any other", () => {
    expect([...OPENING_LANGUAGES].sort()).toEqual(["ar", "fa", "he", "ja", "tr", "zh"]);
    expect(hasOpeningReader("nl")).toBe(false);
    expect(openingDefinition("'''Pluto''' is een dwergplaneet.", "Pluto", { lang: "nl" })).toBeNull();
    expect(readOpeningSentence("Pluto is a dwarf planet.", { lang: "en" })).toBeNull();
  });

  it("removes embedded files under other editions' namespaces, captions and inner links included", () => {
    expect(withoutFileEmbeds("[[Bestand:Hayek.jpg|miniatuur|De econoom [[Friedrich Hayek]]]]Tekst.")).toBe("Tekst.");
    expect(withoutFileEmbeds("[[ملف:X.png|تصغير|200بك]]'''ليبرالية''' هي")).toBe("'''ليبرالية''' هي");
    expect(withoutFileEmbeds("[[File:X.png|thumb]] kept")).toBe("[[File:X.png|thumb]] kept");
  });
});
