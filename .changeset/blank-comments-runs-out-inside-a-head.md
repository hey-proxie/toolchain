---
"@hey-proxie/toolchain": patch
---

`blankComments` reads a `.tsx` or `.jsx` text of repeated unclosed `if(<a>{` or `if(<a<` in linear time, not quadratic (HEY-269). Its output is unchanged.
