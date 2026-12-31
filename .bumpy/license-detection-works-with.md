---
instrument-firmware: patch
---

`ifw init` recognizes a license by its own title instead of any license its text mentions. GPL-3.0 and MPL-2.0 are no longer taken for AGPL-3.0, GPL-2.0 is recognized, and the license text can follow a preamble. A plain slug in `works_with` now gets one error that shows what to write, such as `- device: korg-nts-1`, and `ifw fix` makes that change for hardware in the lists.
