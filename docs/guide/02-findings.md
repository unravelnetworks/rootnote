# Write findings and reuse text

A finding is one issue in the report: how serious it is, where it is, and the text and screenshots that explain it.

## Add a finding

Choose **+ New finding** in the list on the left. A report can hold up to 150 findings. They appear in the report in the same order as in the list; drag them to reorder.

## Set the key facts

At the top of a finding:

1. Choose the **Severity** (1).
2. To add a CVSS score, open the **CVSS calculator** (2) and pick the metrics. Rootnote works out the vector and the score. The calculator uses the report's CVSS version, set in **Sections & scoring**.
3. Fill in **Affected assets**, **Status**, **Vulnerability type** and **CWE**.

![A finding's key facts: Severity marked 1 and the CVSS calculator marked 2.](__IMG_FACTS__)

Rootnote calculates Base scores only: CVSS 3.1 Base, or CVSS 4.0 Base (also called CVSS-B), which leaves out Threat, Environmental and Supplemental metrics. A report uses one CVSS version for every finding, named in the score label. Rootnote does not convert scores between versions.

A finding scored in the other version (after you switch the report's version, or from your finding library) is marked pending, and its old score stays until you replace it. Its calculator suggests the answers whose meaning carries over and marks them **suggested**; review them, choose the rest, then click **Apply**. Until every pending finding is applied or cleared, exports that show CVSS scores, and Findings as CSV, are blocked. You choose the metrics and the severity; it does not choose them for you.

If the report shows CVSS scores and a finding has no vector, the report says *Unscored* for it. That is different from a score of zero.

## Write the text

Below the key facts are the text sections: **Description**, **Impact**, **Recommendations** and so on. In **Sections & scoring** you choose which ones appear, their order and their names. Empty optional sections are left out of the report.

- A blank line starts a new paragraph.
- A line that starts with `- ` becomes a bullet.

If your template needs formatted prose, sections of your own or sub-sections, see [the options at the end of this page](#optional-shape-the-text-and-the-structure).

## Put steps and screenshots in order

**Additional details** is for the steps to reproduce, with screenshots between them. Point between two blocks to show the insert bar, then choose **Text**, **Code** or **Screenshot** (1).

![The insert bar between blocks, with Screenshot marked 1, above a text block.](__IMG_BLOCKS__)

- **Code** blocks keep requests, responses and commands exactly as typed.
- Each block's **⋯** menu moves it, changes its format, or removes it.
- **Move to section…** in a text block's **⋯** menu, once the report has its own sections, sub-sections or starting text, moves its text into a section or sub-section, for example steps you typed here before you had a **Steps to reproduce** section. Add such a section first under **Customize finding structure**; the move lists only sections the report has. An empty section or part takes the block's format; otherwise the formats must match. You can undo the move. This move is unavailable while a converted project is in over-budget recovery.
- **Copy layout from…** in a finding's **⋯** menu, once the report has its own sections, sub-sections or starting text, and on a finding with an empty Additional details, copies the other finding's text and code blocks as empty blocks, preserving their order and formats. Screenshot blocks are skipped; no text or screenshots are copied.
- You can also paste a screenshot (Ctrl+V) or drop image files onto the finding.

The report keeps this order exactly. See [Add and edit screenshots](../screenshots/).

## References

Under **References**, add sources such as an OWASP page or a vendor advisory: a title and, if you like, an address. They are printed as text, not clickable links.

> **Warning:** Never put tokens or passwords in a reference address.

## Replace the prompts

Starter findings contain prompts in double brackets, such as `[[affected endpoint]]`. Replace each one with what you found. **Check & export** lists the ones it finds, but it does not stop the export, so read the report before you send it.

## Reuse findings with the library

The **Finding library** holds findings you want to use again. It is a separate file that you open and save yourself. It keeps a finding's standard fields and their formats. The library copy does not include the text of your own sections or sub-sections; the finding itself keeps all its text, and Rootnote names what the copy leaves out before saving. To keep that text in the library, put it in Description, Additional details, Impact, Threat or Recommendations first.

![The Finding library with the OWASP starter tab marked 1 and Open library marked 2.](__IMG_LIBRARY__)

1. **OWASP starter** (1) has 12 ready-made findings for common web and API issues.
2. **Open library…** (2) opens your own library file.
3. **Add to report** copies an entry into the report. **Save to library**, in a finding's **⋯** menu, does the opposite.

> **Warning:** Library entries keep their text exactly as written. Remove client names, hosts and other client details before you save a finding to the library.

### Client and application names

Write `{client}` and `{application}` in a library entry where the names belong, for example:

> Customers of {client} can read other customers' invoices in {application}.

The starter finding **01 - Object-level authorization bypass** uses `{client}` in its impact, as a worked example.

When an entry contains them and you choose **Add to report**, Rootnote asks for the names. **Client** starts with the client from **Details & cover**; **Application** starts with the last name you used in this report. The preview shows every place that changes. Leave a box empty to leave `{client}` or `{application}` in the text: **Check & export** then lists it, but it does not stop the export. The library entry itself is not changed.

Only those two exact names are filled, and never inside double braces, so a payload such as `{{client}}` stays as it is. Reference addresses are not filled.

When you save a finding to the library, Rootnote can put `{client}` into the entry where the client's name appears in its text. It replaces only the places you tick, and only exact matches of that one name. Your finding is not changed. Check the entry before you reuse it: other client details may still be in there.

## Copy a finding as text

**Copy as text** in a finding's **⋯** menu shows the whole finding as plain text, ready to copy into an email or a ticket.

Next: [Add and edit screenshots](../screenshots/).

## Optional: shape the text and the structure

Everything above is enough to write a full report. The options below are for reports whose template asks for more: formatted prose, sections of your own, sub-sections or starting text for new findings. None of them is on until you choose it, and a report that does not use them is not changed by them.

### Formatted text

Finding prose sections offer **Plain text** (the default), **Formatted** or **Code**. In **Additional details**, choose the format in a text block's **⋯** menu. Titles, names, references and other literal fields are not formatted. Choose **Formatted** where you want:

- `**bold**` and `*italic*`
- `` `code` `` inside a sentence
- lines starting with `- ` for bullets, or `1. ` for a numbered list (numbers always start at 1)
- a line starting with `### ` for a small heading inside the section

Formatted text uses Rootnote's small formatting subset. It does not support links, tables or HTML as formatting; put links in **References**. A backslash before a mark, as in `\*`, prints the mark itself. Switching formats does not rewrite the stored text. Plain text and Code keep their existing behaviour.

The **Executive summary**, **Scope** and **How findings are rated** texts offer Plain text or Formatted.

### Your own sections

Add sections every finding gets, such as **Result**, **Steps to reproduce** or **Root cause**, in **Sections & scoring**: open **Customize finding structure** under the list of finding sections. Everything there is optional; a report that does not use it gets no extra sections or headings. Each finding then has a box for each own section. A section left empty in a finding is not printed in that finding. Rename, reorder or hide them in the list of finding sections; hidden sections keep their text. The names are text sections; no framework catalogue is included. Before deleting a section that contains text, Rootnote asks and names how many findings are affected. You can undo the deletion until the next edit. In over-budget recovery, deletion asks first and cannot be undone. Each section holds up to 20,000 characters per finding, and a finding's own sections up to 120,000 together.

### Sub-sections

A section can be split into named sub-sections, for example Impact into what you demonstrated and what an attacker could do next, if your report template asks for that. Add them under **Customize finding structure**, **Sub-sections and starting text**. Description, Impact, Threat, Recommendations and your own sections can have sub-sections, up to 8 per section and 40 in the report.

Every finding then has one box per sub-section, each with its own format. In the report each sub-section prints as a small heading with its text under it. An empty sub-section is not printed, and a section with no text in it or its sub-sections is left out. Text the section already had stays above its sub-sections as its opening text, so adding sub-sections never moves or loses anything. A section's opening text and its sub-sections share that section's 20,000 characters in each finding.

Before deleting a sub-section that contains text, Rootnote asks and names how many findings are affected. You can undo the deletion until the next edit.

### Starting text for new findings

In the same place you can give a section and its sub-sections starting text, for example a sentence with `[[prompts]]` to fill in. A new blank finding starts with it. Findings added from the library are not changed, and editing it later never changes existing findings. On a finding that already exists, choose **Fill empty boxes from starting text** in its **⋯** menu: only empty boxes are filled, and you can undo it. Plain text containing only spaces and formatted text that renders empty count as empty. Code containing spaces is kept. Starting text can be up to 20,000 characters per section, opening text and sub-sections together, and 120,000 in all. **New from settings** does not copy it, because it can name a client.
