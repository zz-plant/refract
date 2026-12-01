import { describe, expect, it } from "vitest";
import { redactEditorIdentity } from "../redact-editor-identity.js";

// Summaries as each edition's software and tools write them (MediaWiki:Revertpage and
// Undo-summary as they read in 2026, pending-changes rejections, Twinkle, popups), taken from
// article histories with the editors' names replaced by made-up ones.
describe("redactEditorIdentity outside English", () => {
  it.each([
    // German: rollback, undo with a temporary account, a gendered user namespace, pending changes.
    [
      "Änderungen von [[Special:Contributions/Hans Muster|Hans Muster]] ([[User talk:Hans Muster|Diskussion]]) auf die letzte Version von [[:Benutzer:Erika|Erika]] zurückgesetzt",
      "Änderungen von [editor] auf die letzte Version von [editor] zurückgesetzt",
    ],
    [
      "Änderung [[Spezial:Diff/123|123]] von [[Spezial:Beiträge/~2026-14190-71|~2026-14190-71]] rückgängig gemacht; Beleg fehlt",
      "Änderung [[Spezial:Diff/123|123]] von [editor] rückgängig gemacht; Beleg fehlt",
    ],
    ["siehe [[Benutzerin Diskussion:Erika#Quelle|Erika]]", "siehe [editor]"],
    [
      "Die letzte Textänderung von [[Spezial:Beiträge/Hans|Hans]] wurde verworfen und die Version 240114977 von Erika wiederhergestellt.",
      "Die letzte Textänderung von [editor] wurde verworfen und die Version 240114977 von [editor] wiederhergestellt.",
    ],
    // Spanish: rollback with the restored editor in prose, undo with local namespace names.
    [
      "Revertidos los cambios de [[Special:Contributions/Pepe|Pepe]] ([[User talk:Pepe|disc.]]) a la última edición de Lost in subtitles",
      "Revertidos los cambios de [editor] a la última edición de [editor]",
    ],
    [
      "Deshecha la [[Especial:Diff/176360667|edición 176360667]] de [[Especial:Contribuciones/Pepe|Pepe]] ([[Usuario Discusión:Pepe|disc.]]) sin fuente",
      "Deshecha la [[Especial:Diff/176360667|edición 176360667]] de [editor] sin fuente",
    ],
    [
      "Revertir a la revisión 1234 con fecha de 2019-01-08 15:46:53 de Ana usando [[Wikipedia:Popups de navegación|Popups]]",
      "Revertir a la revisión 1234 con fecha de 2019-01-08 15:46:53 de [editor] usando [[Wikipedia:Popups de navegación|Popups]]",
    ],
    // French and Italian.
    [
      "Annulation de la [[Special:Diff/1|modification]] de [[Spécial:Contributions/Jean|Jean]] ([[Discussion utilisatrice:Jean|d]])",
      "Annulation de la [[Special:Diff/1|modification]] de [editor]",
    ],
    [
      "Ripristino alla versione 1234 datata 2016-10-05 11:07:24 di Mario tramite [[Aiuto:Popup di navigazione|popup]]",
      "Ripristino alla versione 1234 datata 2016-10-05 11:07:24 di [editor] tramite [[Aiuto:Popup di navigazione|popup]]",
    ],
    // Swedish and Polish.
    [
      "[[Wikipedia:Tillbakarullning|Rullade tillbaka]] redigeringar av [[Special:Bidrag/Olle|Olle]] ([[Användardiskussion:Olle|diskussion]]) till senaste version av Stina",
      "[[Wikipedia:Tillbakarullning|Rullade tillbaka]] redigeringar av [editor] till senaste version av [editor]",
    ],
    [
      "Wycofano ostatnią zmianę treści (wprowadzoną przez [[Specjalna:Wkład/Jan|Jan]]) i przywrócono wersję 123 autorstwa Anna",
      "Wycofano ostatnią zmianę treści (wprowadzoną przez [editor]) i przywrócono wersję 123 autorstwa [editor]",
    ],
    // Russian and Ukrainian, with the short aliases UT and У.
    [
      "[[ВП:Откат|откат]] правок [[Special:Contribs/Вася|Вася]] ([[UT:Вася|обс.]]) к версии Петя",
      "[[ВП:Откат|откат]] правок [editor] к версии [editor]",
    ],
    ["см. [[У:Петя]]", "см. [editor]"],
    [
      "Відкинуто редагування [[Спеціальна:Внесок/Іван|Іван]] ([[Обговорення користувачки:Іван|обговорення]]) до зробленого Green Zero",
      "Відкинуто редагування [editor] до зробленого [editor]",
    ],
    // Japanese and Turkish name the restored editor before the words.
    [
      "[[Special:Contributions/太郎|太郎]] ([[利用者‐会話:太郎|会話]]) による版を 花子 による版へ[[H:RV|巻き戻し]]",
      "[editor] による版を [editor] による版へ[[H:RV|巻き戻し]]",
    ],
    [
      "[[Özel:Katkılar/Ali|Ali]] ([[Kullanıcı mesaj:Ali|mesaj]]) tarafından yapılan değişiklikler geri döndürülerek, Ayşe tarafından değiştirilmiş son sürüm geri getirildi.",
      "[editor] tarafından yapılan değişiklikler geri döndürülerek, [editor] tarafından değiştirilmiş son sürüm geri getirildi.",
    ],
    // Persian and Arabic, including pending changes.
    [
      "ویرایش [[Special:Contributions/Reza|Reza]] ([[بحث کاربر:Reza|بحث]]) به آخرین تغییری که علی رضایی انجام داده بود واگردانده شد",
      "ویرایش [editor] به آخرین تغییری که [editor] انجام داده بود واگردانده شد",
    ],
    [
      "اولین تغییر متن رد شد (توسط [[ویژه:مشارکت‌ها/Reza|Reza]]) که ادامهٔ نسخهٔ 27222545 توسط Sara بود",
      "اولین تغییر متن رد شد (توسط [editor]) که ادامهٔ نسخهٔ 27222545 توسط [editor] بود",
    ],
    [
      "الرجوع عن تعديل معلق واحد من [[خاص:مساهمات/Omar|Omar]] إلى نسخة 123 من محمد أحمد.",
      "الرجوع عن تعديل معلق واحد من [editor] إلى نسخة 123 من [editor].",
    ],
    // Czech quotes the name; Korean uses short namespace aliases.
    [
      "Editace uživatele „[[Speciální:Příspěvky/Petr|Petr]]“ vrácena do předchozího stavu, jehož autorem je „Jana“.",
      "Editace uživatele „[editor]“ vrácena do předchozího stavu, jehož autorem je „[editor]“.",
    ],
    [
      "[[특:기여/철수|철수]]([[:사토:철수|토론]])의 편집을 영희의 마지막 판으로 되돌림",
      "[editor]의 편집을 [editor]의 마지막 판으로 되돌림",
    ],
  ])("%s", (summary, expected) => {
    expect(redactEditorIdentity(summary)).toBe(expected);
  });

  it("drops a user link that the 255-character limit cut off before its brackets", () => {
    expect(
      redactEditorIdentity(
        "Annullate le modifiche di [[Special:Contributions/X|X]], riportata alla versione precedente di [[User:Phantomas|Phant",
      ),
    ).toBe("Annullate le modifiche di [editor], riportata alla versione precedente di [editor]");
  });

  it("names no temporary account, linked or bare", () => {
    expect(redactEditorIdentity("rv ~2026-14190-71 and ~2025-1234")).toBe("rv [editor] and [editor]");
  });

  it("keeps a tool's name when its page sits in its author's user space, and drops the author", () => {
    expect(redactEditorIdentity("[[Benutzer:Aka/Tippfehler|Tippfehler entfernt]], Kleinkram")).toBe(
      "Tippfehler entfernt, Kleinkram",
    );
    expect(redactEditorIdentity("Reemplazos con [[Usuario:Benjavalero/Replacer|Replacer]]: «Parque»")).toBe(
      "Reemplazos con Replacer: «Parque»",
    );
    // A label that is the user's name, or a link with no label, still goes.
    expect(redactEditorIdentity("[[User:Aka/Sandbox|Aka's sandbox]] test")).toBe("[editor] test");
    expect(redactEditorIdentity("see [[User:Aka/Sandbox]]")).toBe("see [editor]");
  });

  it("drops a bot's name that opens its own summary", () => {
    expect(redactEditorIdentity("MalarzBOT: poprawki")).toBe("[editor]: poprawki");
    expect(redactEditorIdentity("Bot: fixing links")).toBe("Bot: fixing links");
  });

  it("leaves text that only resembles these forms", () => {
    expect(redactEditorIdentity("caused by fire, see [[User talk page]]")).toBe(
      "caused by fire, see [[User talk page]]",
    );
    expect(redactEditorIdentity("Revert auf Version von 12:00, siehe Diskussion")).toBe(
      "Revert auf Version von 12:00, siehe Diskussion",
    );
    expect(redactEditorIdentity("/* Tarih öncesi Anadolu ve Doğu Trakya */")).toBe(
      "/* Tarih öncesi Anadolu ve Doğu Trakya */",
    );
  });
});
