# Logo

The IFW mark: the "I" is a 1/4" TS jack plug for the instruments, and "FW" is drawn as PCB traces with through-hole pads for the firmware. It is black and white only.

| File | Use |
|---|---|
| [ifw-mark-black.svg](ifw-mark-black.svg) | The mark on light backgrounds. Transparent background. |
| [ifw-mark-white.svg](ifw-mark-white.svg) | The mark on dark backgrounds. Transparent background. |
| [ifw-icon.svg](ifw-icon.svg), [ifw-icon-512.png](ifw-icon-512.png) | Square icon, white on black: the GitHub organisation avatar, which GitHub shows as a rounded square at sizes down to 16 px. The mark fills 86% of the width so it stays readable small, which means a circle crop would clip its ends. |
| [favicon.svg](favicon.svg) | Browser tab icon: a rounded black square. |
| [ifw-social.svg](ifw-social.svg), [ifw-social-1280x640.png](ifw-social-1280x640.png) | Link preview image, the size GitHub's social preview setting asks for. |

The SVGs use no fonts or scripts. The holes in the pads are cut out with a mask, so the background shows through them.

Below about 32 px the gap under the jack tip and the holes in the pads fill in; the mark still reads as "IFW", but don't rely on the details at that size.

## Changing the files

Edit the SVGs by hand; the mark is a few paths and circles on a 210 x 96 grid. Regenerate the PNGs after a change, for example with `rsvg-convert -w 512 ifw-icon.svg -o ifw-icon-512.png` and `rsvg-convert -w 1280 ifw-social.svg -o ifw-social-1280x640.png`.

## Licence

The logo is [CC BY 4.0](../LICENSES/CC-BY-4.0.txt), like the docs. Credit "the instrument-firmware Schema Working Group" when you use it.
