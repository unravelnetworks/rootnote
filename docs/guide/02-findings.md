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

### Formatted text

Each text box has a format list: **Plain text**, **Formatted** or **Code**. Plain text is the default. Choose **Formatted** for a box where you want:

- `**bold**` and `*italic*`
- `` `code` `` inside a sentence
- lines starting with `- ` for bullets, or `1. ` for a numbered list (numbers always start at 1)
- a line starting with `### ` for a small heading inside the section

Anything else stays exactly as typed. Links, tables and HTML are not formatting; put links in **References**. Switching the format never changes your text, only how it prints.

The **Executive summary**, **Scope** and **How findings are rated** texts can be Formatted too.

### Your own sections

Add sections every finding gets, such as **Result**, **Steps to reproduce** or **Root cause**, in **Sections & scoring** under **Your own finding sections**. Each finding then has a box for each one. A section left empty in a finding is not printed in that finding. Rename, reorder or hide them in the list of finding sections. **Delete** says how many findings have text in the section, and **Undo** brings it all back. A finding's own sections can hold 120,000 characters together.

## Put steps and screenshots in order

**Additional details** is for the steps to reproduce, with screenshots between them. Point between two blocks to show the insert bar, then choose **Text**, **Code** or **Screenshot** (1).

![The insert bar between blocks, with Screenshot marked 1, above a text block.](__IMG_BLOCKS__)

- **Code** blocks keep requests, responses and commands exactly as typed.
- Each block's **⋯** menu moves it, changes it between text and code, or removes it.
- You can also paste a screenshot (Ctrl+V) or drop image files onto the finding.

The report keeps this order exactly. See [Add and edit screenshots](../screenshots/).

## References

Under **References**, add sources such as an OWASP page or a vendor advisory: a title and, if you like, an address. They are printed as text, not clickable links.

> **Warning:** Never put tokens or passwords in a reference address.

## Replace the prompts

Starter findings contain prompts in double brackets, such as `[[affected endpoint]]`. Replace each one with what you found. **Check & export** lists the ones it finds, but it does not stop the export, so read the report before you send it.

## Reuse findings with the library

The **Finding library** holds findings you want to use again. It is a separate file that you open and save yourself. It keeps a finding's standard fields and their formats, but not the text of your own sections; Rootnote says so before saving.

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
