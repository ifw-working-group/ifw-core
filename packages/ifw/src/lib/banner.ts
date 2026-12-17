/**
 * The IFW mark as text, for the top of interactive commands. It follows
 * logo/ifw-mark-black.svg: the "I" is a 1/4" TS jack plug (tip, gap, sleeve,
 * body) and "FW" is PCB traces ending in through-hole pads. The plug uses
 * quarter blocks for its chamfered tip and the rounded corners of its body.
 */
export const LOGO = [
  ' ▟▙    ╭────o   o       o',
  ' ▀▀    │        │       │',
  ' ██    │        │   o   │',
  ' ██    ├───o    │   │   │',
  '▗██▖   │        │   │   │',
  '████   │         ╲ ╱ ╲ ╱',
  '▜██▛   o          o   o',
].join('\n');
