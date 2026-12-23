---
"@hey-proxie/toolchain": patch
---

`blankComments` reads a `.tsx` or `.jsx` text of JSX elements nested in braces and closed by the wrong name in linear time, not quadratic, where the braces open or close a `(` around them, as in `x=<a>{(` repeated and then `}</b>` repeated (HEY-309). Its output is unchanged.
