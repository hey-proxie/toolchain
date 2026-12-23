---
"@hey-proxie/toolchain": patch
---

`blankComments` reads a `.tsx` or `.jsx` text of repeated `if(<a>{)` or `if(<a<)` in linear time, not quadratic (HEY-307). Its output is unchanged.
