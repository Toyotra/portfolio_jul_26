// Logos for the skills screen. Brand marks come from simple-icons (bundled, tree-shaken);
// skills without a brand get a small line glyph drawn in the same 24×24 box.
import {
  siAutodesk, siDassaultsystemes, siFigma, siKicad, siStmicroelectronics, siArduino, siRaspberrypi,
  siPython, siCplusplus, siOpenjdk, siOpencv, siUltralytics, siTensorflow, siPytorch, siFlask,
  siRos, siLinux, siGit, siDocker,
} from 'simple-icons';

const brand = (icon, color) => ({ svg: `<path d="${icon.path}" fill="currentColor"/>`, color: color || '#' + icon.hex });
const glyph = (d, color) => ({ svg: `<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</g>`, color });

// brand colours that vanish on the dark glass are swapped for their lighter house colour
const ICONS = {
  'Fusion 360': brand(siAutodesk, '#ff9b42'),
  'SolidWorks': brand(siDassaultsystemes, '#ff5a4e'),
  'Autodesk Inventor': brand(siAutodesk, '#f5c242'),
  'FEA / CFD': glyph('<path d="M3 20 12 4l9 16Z"/><path d="M7.5 12h9M12 4v16M5.3 16h13.4M7.5 12 12 20l4.5-8"/>', '#7fe3ff'),
  'Figma': brand(siFigma),
  'KiCad': brand(siKicad, '#6f8bff'),
  'Altium Designer': glyph('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 7h4v4M17 17h-4v-4M7 17l4-4M17 7l-4 4"/><circle cx="7" cy="7" r="1"/><circle cx="17" cy="17" r="1"/>', '#a5b833'),
  'STM32CubeIDE': brand(siStmicroelectronics, '#3cb4e6'),
  'Teensy': glyph('<rect x="6" y="6" width="12" height="12" rx="1.5"/><path d="M9 3v3M12 3v3M15 3v3M9 18v3M12 18v3M15 18v3M3 9h3M3 12h3M3 15h3M18 9h3M18 12h3M18 15h3"/><path d="M10 10h4v4h-4z"/>', '#4fd17a'),
  'Arduino': brand(siArduino, '#1bb5bd'),
  'Raspberry Pi': brand(siRaspberrypi, '#e0457b'),
  'I2C · SPI · UART': glyph('<path d="M3 7h3l2-3 2 6 2-6 2 6 2-6 2 3h3"/><path d="M3 17h4v-3h4v3h4v-3h4v3h2"/>', '#ffb36b'),
  'Python': brand(siPython, '#5b9bd5'),
  'C++': brand(siCplusplus, '#5c8dd6'),
  'Java': brand(siOpenjdk, '#f89820'),
  'OpenCV': brand(siOpencv, '#8a72ff'),
  'YOLO': brand(siUltralytics, '#3d7bff'),
  'TensorFlow': brand(siTensorflow),
  'PyTorch': brand(siPytorch),
  'Flask': brand(siFlask, '#7fd3df'),
  'ROS2': brand(siRos, '#5aa2ff'),
  'Gazebo': glyph('<path d="M12 3 4 7.5v9L12 21l8-4.5v-9Z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>', '#f58113'),
  'MATLAB Simulink': glyph('<rect x="2.5" y="8" width="5" height="8" rx="1"/><rect x="16.5" y="8" width="5" height="8" rx="1"/><path d="M7.5 12h3M13.5 12h3"/><path d="M10.5 9.5 13.5 12l-3 2.5Z"/>', '#e16737'),
  'LiDAR + SLAM': glyph('<circle cx="12" cy="12" r="2"/><path d="M12 3a9 9 0 0 1 9 9M12 6.5a5.5 5.5 0 0 1 5.5 5.5"/><path d="M3 12a9 9 0 0 0 9 9M6.5 12a5.5 5.5 0 0 0 5.5 5.5"/>', '#5ef0ff'),
  'Linux': brand(siLinux),
  'Git': brand(siGit),
  'Docker': brand(siDocker, '#4d9bff'),
  'FDM + SLA printing': glyph('<path d="M4 3h16v4H4z"/><path d="M10 7v3l2 2 2-2V7"/><path d="M6 21h12M8 21v-3h8v3M9 18v-2h6v2"/>', '#ff8a3d'),
  'Silicone molding': glyph('<path d="M4 9h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><path d="M8 9c0-3 1.5-5 4-5s4 2 4 5"/><path d="M8 15c1.3 1 2.7 1 4 0s2.7-1 4 0"/>', '#ff7fb0'),
  'DFM for CNC': glyph('<path d="M9 3h6v5H9z"/><path d="M12 8v4M10.5 12h3l-1.5 3Z"/><path d="M3 20h18M5 20v-3h14v3"/>', '#c3d0e6'),
  'Sheet metal': glyph('<path d="M3 17 9 11h12l-6 6Z"/><path d="M9 11V6h12v5M3 17v-3"/>', '#9fb4cc'),
  'Soldering': glyph('<path d="M4 20 14 10M14 10l3-3 3 3-3 3Z"/><path d="M4 20l2-5 3 3Z"/><path d="M17 3c0 1.5 1 2 1 3"/>', '#ffd166'),
};
const FALLBACK = glyph('<circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/>', '#8ea6c8');

export function skillIcon(name) {
  const ic = ICONS[name] || FALLBACK;
  return { color: ic.color, svg: `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">${ic.svg}</svg>` };
}
