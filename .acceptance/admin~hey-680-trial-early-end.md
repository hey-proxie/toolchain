Trial workflows for HEY-680, never merged: they run the two actions once each on real runs.

Acceptance:

```bash
git ls-files .github/workflows/trial-t1.yml | grep -q trial-t1
```
