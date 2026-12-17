<?php

namespace CepsSuite;

use ZipArchive;

/**
 * Minimal, zero-dependency native OOXML (.xlsx) generator using ZipArchive.
 * Supports multiple named worksheets, exact column letters (including sparse columns like B..U),
 * and proper XML escaping without corrupt-file warnings in Microsoft Excel.
 */
class XlsxBuilder
{
    /**
     * @param array<int, array{name: string, rows: array<int, array<string, string|int|float|null>>}> $sheets
     */
    public static function buildBinary(array $sheets): string
    {
        $tmp = tempnam(sys_get_temp_dir(), 'ceps_xlsx_');
        $zip = new ZipArchive();
        if ($zip->open($tmp, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new \RuntimeException('No se pudo inicializar ZipArchive para .xlsx');
        }

        $esc = static fn (string $s): string => htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');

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

        // xl/styles.xml (CEPS Paso del Norte #0A162B header + white bold text)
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
            . '</styleSheet>'
        );

        // xl/workbook.xml & xl/_rels/workbook.xml.rels
        $wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            . '<sheets>';
        $wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';

        foreach ($sheets as $idx => $sh) {
            $n = $idx + 1;
            $wb .= "<sheet name=\"{$esc($sh['name'])}\" sheetId=\"{$n}\" r:id=\"rId{$n}\"/>";
            $wbRels .= "<Relationship Id=\"rId{$n}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet{$n}.xml\"/>";

            $colWidths = [];
            foreach ($sh['rows'] as $cols) {
                foreach ($cols as $colLetter => $val) {
                    if ($val === null || $val === '') {
                        continue;
                    }
                    $len = mb_strlen((string) $val, 'UTF-8');
                    if (!isset($colWidths[$colLetter]) || $len > $colWidths[$colLetter]) {
                        $colWidths[$colLetter] = $len;
                    }
                }
            }
            $colsXml = '';
            if (!empty($colWidths)) {
                $colsXml .= '<cols>';
                foreach ($colWidths as $colLetter => $maxLen) {
                    $colIdx = 0;
                    for ($k = 0; $k < strlen($colLetter); $k++) {
                        $colIdx = $colIdx * 26 + (ord($colLetter[$k]) - 64);
                    }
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
                $ws .= "<row r=\"{$rowNum}\">";
                foreach ($cols as $colLetter => $val) {
                    if ($val === null || $val === '') {
                        continue;
                    }
                    $ref = "{$colLetter}{$rowNum}";
                    $style = $rowNum === 1 ? ' s="1"' : '';
                    if (is_int($val) || is_float($val)) {
                        $ws .= "<c r=\"{$ref}\"{$style}><v>{$val}</v></c>";
                    } else {
                        $s = (string) $val;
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
        $wbRels .= "<Relationship Id=\"rId99\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>";

        $zip->addFromString('xl/workbook.xml', $wb);
        $zip->addFromString('xl/_rels/workbook.xml.rels', $wbRels);
        $zip->close();

        $bin = (string) file_get_contents($tmp);
        @unlink($tmp);
        return $bin;
    }
}
