<?php

namespace CepsSuite;

use ZipArchive;

/**
 * Minimal, zero-dependency native OOXML (.xlsx) generator using ZipArchive.
 * Strictly orders <cols> and <c> elements by column index, strips invalid XML 1.0
 * control characters, and sanitizes worksheet names so Microsoft Excel Desktop
 * (Windows & Mac) opens every workbook cleanly with zero repair warnings.
 */
class XlsxBuilder
{
    private static function colToIndex(string $colLetter): int
    {
        $colIdx = 0;
        $u = strtoupper(trim($colLetter));
        for ($k = 0; $k < strlen($u); $k++) {
            $c = ord($u[$k]);
            if ($c >= 65 && $c <= 90) {
                $colIdx = $colIdx * 26 + ($c - 64);
            }
        }
        return $colIdx;
    }

    private static function stripXmlControlChars(string $s): string
    {
        $clean = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $s);
        return $clean !== null ? $clean : '';
    }

    private static function sanitizeSheetName(string $name, int $idx): string
    {
        $clean = self::stripXmlControlChars($name);
        $clean = preg_replace('/[:\\\/\?\*\[\]]/', ' ', $clean) ?? $clean;
        $clean = trim(preg_replace('/\s+/', ' ', $clean) ?? $clean);
        if ($clean === '') {
            $clean = 'Hoja ' . ($idx + 1);
        }
        return mb_substr($clean, 0, 31, 'UTF-8');
    }

    /**
     * @param array<int, array{name: string, rows: array<int, array<string, string|int|float|null>>}> $sheets
     */
    public static function buildBinary(array $sheets): string
    {
        if (empty($sheets)) {
            $sheets = [['name' => 'Datos', 'rows' => [['A' => 'Sin datos']]]];
        }

        $tmp = tempnam(sys_get_temp_dir(), 'ceps_xlsx_');
        $zip = new ZipArchive();
        if ($zip->open($tmp, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new \RuntimeException('No se pudo inicializar ZipArchive para .xlsx');
        }

        $esc = static fn (string $s): string => htmlspecialchars(self::stripXmlControlChars($s), ENT_XML1 | ENT_QUOTES, 'UTF-8');

        // [Content_Types].xml
        $ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>'
            . '<Default Extension="xml" ContentType="application/xml"/>'
            . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            . '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>';
        foreach ($sheets as $idx => $sh) {
            $n = $idx + 1;
            $ct .= "<Override PartName=\"/xl/worksheets/sheet{$n}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>";
        }
        $ct .= '</Types>';
        $zip->addFromString('[Content_Types].xml', $ct);

        // _rels/.rels
        $zip->addFromString('_rels/.rels',
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            . '</Relationships>'
        );

        // xl/styles.xml (CEPS Paso del Norte #0A162B header + white bold text + gold border)
        $zip->addFromString('xl/styles.xml',
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            . '<fonts count="2">'
            . '<font><sz val="11"/><color rgb="FF0A162B"/><name val="Calibri"/></font>'
            . '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
            . '</fonts>'
            . '<fills count="3">'
            . '<fill><patternFill patternType="none"/></fill>'
            . '<fill><patternFill patternType="gray125"/></fill>'
            . '<fill><patternFill patternType="solid"><fgColor rgb="FF0A162B"/><bgColor indexed="64"/></patternFill></fill>'
            . '</fills>'
            . '<borders count="2">'
            . '<border><left/><right/><top/><bottom/><diagonal/></border>'
            . '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="medium"><color rgb="FFD4AF37"/></bottom><diagonal/></border>'
            . '</borders>'
            . '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            . '<cellXfs count="2">'
            . '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
            . '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>'
            . '</cellXfs>'
            . '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
            . '</styleSheet>'
        );

        // xl/workbook.xml & xl/_rels/workbook.xml.rels
        $wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            . '<sheets>';
        $wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';

        $usedNames = [];
        foreach ($sheets as $idx => $sh) {
            $n = $idx + 1;
            $sName = self::sanitizeSheetName((string) ($sh['name'] ?? ''), $idx);
            if (isset($usedNames[$sName])) {
                $sName = mb_substr($sName, 0, 28, 'UTF-8') . " ({$n})";
            }
            $usedNames[$sName] = true;

            $wb .= "<sheet name=\"{$esc($sName)}\" sheetId=\"{$n}\" r:id=\"rId{$n}\"/>";
            $wbRels .= "<Relationship Id=\"rId{$n}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet{$n}.xml\"/>";

            // Compute column widths keyed by numeric colIdx, sorted strictly ascending
            $colWidthsByIdx = [];
            foreach ($sh['rows'] as $cols) {
                foreach ($cols as $colLetter => $val) {
                    if ($val === null || $val === '') {
                        continue;
                    }
                    $cIdx = self::colToIndex((string) $colLetter);
                    if ($cIdx <= 0) {
                        continue;
                    }
                    $len = mb_strlen(self::stripXmlControlChars((string) $val), 'UTF-8');
                    if (!isset($colWidthsByIdx[$cIdx]) || $len > $colWidthsByIdx[$cIdx]) {
                        $colWidthsByIdx[$cIdx] = $len;
                    }
                }
            }
            ksort($colWidthsByIdx, SORT_NUMERIC);

            $colsXml = '';
            if (!empty($colWidthsByIdx)) {
                $colsXml .= '<cols>';
                foreach ($colWidthsByIdx as $colIdx => $maxLen) {
                    $w = max(12, min(48, $maxLen + 4));
                    $colsXml .= "<col min=\"{$colIdx}\" max=\"{$colIdx}\" width=\"{$w}\" customWidth=\"1\"/>";
                }
                $colsXml .= '</cols>';
            }

            $ws = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                . $colsXml
                . '<sheetData>';
            foreach ($sh['rows'] as $rIdx => $cols) {
                $rowNum = $rIdx + 1;
                // Sort cells within the row strictly by column index ascending
                $sortedCells = [];
                foreach ($cols as $colLetter => $val) {
                    if ($val === null || $val === '') {
                        continue;
                    }
                    $cIdx = self::colToIndex((string) $colLetter);
                    if ($cIdx <= 0) {
                        continue;
                    }
                    $sortedCells[$cIdx] = [strtoupper(trim((string) $colLetter)), $val];
                }
                ksort($sortedCells, SORT_NUMERIC);

                $ws .= "<row r=\"{$rowNum}\">";
                foreach ($sortedCells as [$colLetter, $val]) {
                    $ref = "{$colLetter}{$rowNum}";
                    $style = $rowNum === 1 ? ' s="1"' : '';
                    if (is_int($val) || is_float($val)) {
                        if (is_nan((float) $val) || is_infinite((float) $val)) {
                            continue;
                        }
                        $ws .= "<c r=\"{$ref}\"{$style}><v>{$val}</v></c>";
                    } else {
                        $s = self::stripXmlControlChars((string) $val);
                        if ($s === '') {
                            continue;
                        }
                        if (preg_match('/^[=+\-@]/', $s)) {
                            $s = "'" . $s;
                        }
                        $ws .= "<c r=\"{$ref}\" t=\"inlineStr\"{$style}><is><t xml:space=\"preserve\">{$esc($s)}</t></is></c>";
                    }
                }
                $ws .= '</row>';
            }
            $ws .= '</sheetData></worksheet>';
            $zip->addFromString("xl/worksheets/sheet{$n}.xml", $ws);
        }

        $wb .= '</sheets></workbook>';
        $wbRels .= '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';

        $zip->addFromString('xl/workbook.xml', $wb);
        $zip->addFromString('xl/_rels/workbook.xml.rels', $wbRels);
        $zip->close();

        $bin = (string) file_get_contents($tmp);
        @unlink($tmp);
        return $bin;
    }
}
