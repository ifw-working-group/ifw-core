/**
 * The IFW mark as text, for the top of interactive commands. It follows
 * logo/ifw-mark-black.svg: the "I" is a 1/4" TS jack plug (tip, gap, sleeve,
 * body) and "FW" is PCB traces ending in through-hole pads. Quarter blocks
 * give each character cell four pixels, so the traces can be as wide as the
 * plug's sleeve, as they are in the logo.
 */
export const LOGO = [
  ' ▟▙     ████████▛▜▖   ▗▛▜▖          ▗▛▜▖',
  ' ▀▀     ██      ▀▀     ██            ██',
  ' ██     ██             ██            ██',
  ' ██     ██             ██    ▗▛▜▖    ██',
  ' ██     ███████▀▙      ██     ██     ██',
  '▗██▖    ██    ▝▀▘      ██     ██     ██',
  '████    ██             ▜█▙   ▟██▙   ▟█▛',
  '████    ██              ▝▜█▄█▛▘▝▜█▄█▛▘',
  '▜██▛   ▝▙▟▘               ▜▄▛    ▜▄▛',
].join('\n');
