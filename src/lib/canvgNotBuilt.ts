/**
 * Stands in for `canvg` in both builds. jsPDF loads that library (53 KB
 * gzipped) for one method, `addSvgAsImage`, which nothing here calls: charts
 * reach a PDF through html2canvas and the logo as vector paths (utils/pdfBrand).
 * Reached all the same, it says so, and jsPDF rejects the call with this.
 */
throw new Error('Drawing an SVG into a PDF is not built in. Remove the canvg alias from both Vite configs first.');

export {};
