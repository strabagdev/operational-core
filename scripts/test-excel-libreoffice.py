"""Opt-in synthetic workbook audit using actual LibreOffice through UNO.

Requires python3-uno and LibreOffice (or an isolated unpacked installation).
Called by excel-round-trip.postgres.test.ts; never connects to a database itself.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import uuid

import uno


def property_value(name, value):
    prop = uno.createUnoStruct("com.sun.star.beans.PropertyValue")
    prop.Name, prop.Value = name, value
    return prop


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("operation", choices=["save", "edit", "sort", "filter", "paste", "new-sort"])
    args = parser.parse_args()
    pipe = "opco_excel_" + uuid.uuid4().hex
    with tempfile.TemporaryDirectory(prefix="opco-office-profile-") as profile:
        process = subprocess.Popen([
            os.environ.get("LIBREOFFICE_BIN", "soffice"),
            "-env:UserInstallation=" + Path(profile).as_uri(),
            "--headless", "--norestore", "--nodefault", "--nofirststartwizard",
            "--accept=pipe,name=" + pipe + ";urp;StarOffice.ServiceManager",
        ], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        desktop = None
        document = None
        try:
            context = uno.getComponentContext()
            resolver = context.ServiceManager.createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver", context)
            for _ in range(200):
                try:
                    remote = resolver.resolve("uno:pipe,name=" + pipe + ";urp;StarOffice.ComponentContext")
                    break
                except Exception:
                    if process.poll() is not None:
                        raise RuntimeError(process.stderr.read().decode())
                    time.sleep(0.1)
            else:
                raise RuntimeError("LibreOffice did not become ready")
            desktop = remote.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", remote)
            document = desktop.loadComponentFromURL(args.source.resolve().as_uri(), "_blank", 0, (
                property_value("Hidden", True), property_value("ReadOnly", False),
                property_value("MacroExecutionMode", uno.getConstantByName("com.sun.star.document.MacroExecMode.NEVER_EXECUTE")),
                property_value("UpdateDocMode", uno.getConstantByName("com.sun.star.document.UpdateDocMode.NO_UPDATE")),
            ))
            if document is None:
                raise RuntimeError("LibreOffice could not open the synthetic workbook")
            sheet = document.Sheets.getByIndex(0)
            cursor = sheet.createCursor()
            cursor.gotoEndOfUsedArea(False)
            end = cursor.RangeAddress
            if args.operation == "edit":
                sheet.getCellByPosition(2, 1).String = "LibreOffice edit"
                sheet.getCellByPosition(4, 1).Value = 999
            elif args.operation == "paste":
                values = sheet.getCellRangeByPosition(2, 1, 3, 1).getDataArray()
                sheet.getCellRangeByPosition(2, 2, 3, 2).setDataArray(values)
            elif args.operation == "new-sort":
                sheet.getCellByPosition(2, end.EndRow + 1).String = "AAA appended"
                sheet.getCellByPosition(3, end.EndRow + 1).Value = 1
                end.EndRow += 1
            if args.operation in ["sort", "new-sort"]:
                area = sheet.getCellRangeByPosition(0, 0, end.EndColumn, end.EndRow)
                sort_field = uno.createUnoStruct("com.sun.star.table.TableSortField")
                sort_field.Field, sort_field.IsAscending = 2, True
                descriptor = (
                    property_value("IsSortColumns", False), property_value("ContainsHeader", True),
                    property_value("BindFormatsToContent", True),
                    property_value("SortFields", uno.Any("[]com.sun.star.table.TableSortField", (sort_field,))),
                )
                area.sort(descriptor)
            elif args.operation == "filter":
                area = sheet.getCellRangeByPosition(0, 0, end.EndColumn, end.EndRow)
                descriptor = area.createFilterDescriptor(True)
                descriptor.ContainsHeader = True
                field = uno.createUnoStruct("com.sun.star.sheet.TableFilterField")
                field.Field, field.IsNumeric, field.StringValue = 2, False, "Original"
                field.Operator = uno.Enum("com.sun.star.sheet.FilterOperator", "EQUAL")
                descriptor.setFilterFields((field,))
                area.filter(descriptor)
            document.storeAsURL(args.destination.resolve().as_uri(), (
                property_value("FilterName", "Calc MS Excel 2007 XML"), property_value("Overwrite", True),
            ))
            print(json.dumps({"operation": args.operation, "sheets": document.Sheets.getCount(), "rows": end.EndRow,
                "names": [sheet.getCellByPosition(2, row).String for row in range(1, end.EndRow + 1)],
                "hiddenRows": sum(not sheet.Rows.getByIndex(row).IsVisible for row in range(1, end.EndRow + 1)),
            }))
        finally:
            if document is not None: document.close(True)
            if desktop is not None: desktop.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.terminate()
                process.wait(timeout=5)


if __name__ == "__main__":
    main()
