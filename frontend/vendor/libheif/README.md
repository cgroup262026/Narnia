Unmodified `src/lib/libheif-without-unsafe-eval.js` from [heic-to 1.6.7](https://registry.npmjs.org/heic-to/-/heic-to-1.6.7.tgz).
The build uses [libheif 1.23.7](https://github.com/strukturag/libheif/tree/v1.23.7) and [libde265 1.0.16](https://github.com/strukturag/libde265/tree/v1.0.16).
See LICENSE.txt and the [upstream build project](https://github.com/hoppergee/heic-to).
Only the fallback module worker imports this file. Replace it with a compatible ES module exporting the libheif factory to use a different build.
