# Spike: Persian PDF export (v0.3)

**Status:** experimental, behind `--experimental-persian-pdf --font <file.ttf>`. An experimental Persian PDF is always marked as a draft, even for an approved version. **DOCX is the supported Persian format.**

## Question

Can CareerPilot produce a correct Persian (right-to-left) PDF in pure JavaScript, on Windows, macOS and Linux, with no native tools, browsers or paid services?

## What a correct Persian PDF needs

1. **Shaping:** Persian letters change form by position (initial, medial, final, isolated), and some pairs join into ligatures (لا). This needs OpenType shaping with the font's Arabic-script features.
2. **Bidirectional ordering:** a line mixes right-to-left Persian with left-to-right English words, numbers and punctuation ("ساخت API با TypeScript و ۵ سال"). The display order comes from the Unicode Bidirectional Algorithm (UBA), not from the text order.
3. **Mirroring:** brackets in right-to-left runs are drawn mirrored.
4. **A font with Persian glyphs,** including Persian digits (۰-۹), ی and ک. The PDF standard fonts have none.
5. **Line wrapping** in logical order, then reordering of each line.
6. **Text extraction:** selecting and copying text from the PDF should give the right characters.

## Approach tried

- **pdfkit** (already used for English PDF) embeds TrueType/OpenType fonts and shapes text with **fontkit**, which applies the font's Arabic shaping and reverses runs it identifies as Arabic script.
- **bidi-js** (pure JavaScript UBA implementation) computes embedding levels per line; CareerPilot applies rule L2 (reversing runs by level) itself.
- Each word is drawn separately at a computed position, right to left. Drawing a whole mixed line in one call let pdfkit lay words out left to right, and passing an explicit OpenType feature list broke the لا ligature, so neither is used.
- Persian digits inside left-to-right runs are pre-reversed to cancel fontkit's own reversal; lone brackets are mirrored with a small table.
- Lines are wrapped on logical text with the same per-word measurement used for drawing.
- Since v0.3, Persian list lines (contact details, title and employer, skills) put a right-to-left mark after each item so neighbouring English items stay apart; the marks steer ordering and are not drawn.

## Results (2026-12-08, Linux, pdfkit 0.21, bidi-js 1.1)

Checked by rendering pages to images (pdftoppm) and by eye:

| Check | DejaVu Sans | GNU FreeSerif |
|---|---|---|
| Letter joining and ligatures | correct | correct |
| Mixed Persian/English word order | correct | correct |
| Persian digits and dates (۲۰۲۱, ۴۰٪) | correct | correct |
| Brackets in Persian text | correct | correct |
| Contact line order (email, city, country) | correct after the RLM change | correct |
| Text copied from the PDF | Persian words come out in reversed character order | same |

Not checked: Vazirmatn, Sahel, IRANSans and other fonts Iranian users prefer (not available in the test environment); Windows and macOS system fonts (Tahoma, Segoe UI, Geeza Pro); kashida justification; diacritics (harakat); very long words; Jalali calendar dates in PDF (they use the same text as DOCX and should work, but are not visually verified).

## Conclusion

A readable Persian PDF is feasible in pure JavaScript, but v0.3 does not reach "final" quality:

- **Copy and paste is wrong:** the drawn glyph order is visual, so text extracted from the PDF (by people or applicant tracking systems) comes out reversed. This alone rules it out as a final export, because resumes are often parsed by ATS software.
- **No font is bundled:** the user must point to a font file. Bundling a font (for example Vazirmatn, SIL Open Font License) would add about 100-500 KB and needs a licence review.
- **Only two fonts were checked.**

## Recommendation

Keep Persian PDF experimental in v0.3 and v0.4. To make it final:

1. Add an ActualText / ToUnicode mapping per word (or draw logical text with a marked-content span) so extraction gives logical order; verify with `pdftotext` and one ATS parser.
2. Bundle one OFL Persian font after a licence review, and test with Vazirmatn and the Windows and macOS system fonts.
3. Add visual regression images for a fixed sample resume on all three operating systems.

Until then, users who need a Persian PDF should export DOCX and save it as PDF from Word or LibreOffice, which handle shaping, ordering and text extraction.
