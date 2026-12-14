Option Explicit
On Error Resume Next
Dim app, root, output, names, modes, i, book, sheet, area, headers, col, qty, observation, row, hidden, notes, manifest, beforeCount, afterCount
root = WScript.Arguments(0)
output = WScript.Arguments(1)
Set app = CreateObject("Excel.Application")
Check "create"
app.Visible = False
app.DisplayAlerts = False
app.EnableEvents = False
app.AskToUpdateLinks = False
app.AutomationSecurity = 3
Check "security"
WScript.Echo "EXCEL_VERSION=" & app.Version & ";BUILD=" & app.Build & ";OS=" & app.OperatingSystem & ";DECIMAL=" & app.International(3)
names = Array("01-retiro-colaciones-base.xlsx", "02-retiro-colaciones-editables.xlsx", "03-retiro-colaciones-solo-lectura.xlsx", "04-retiro-colaciones-concurrencia.xlsx", "05-todos-los-tipos.xlsx", "06-plantilla-personas.xlsx", "01-retiro-colaciones-base.xlsx", "01-retiro-colaciones-base.xlsx", "01-retiro-colaciones-base.xlsx")
modes = Array("base", "editables", "readonly", "concurrencia", "tipos", "plantilla", "sort", "filter", "paste")
For i = 0 To UBound(names)
 Set book = app.Workbooks.Open(root & "\" & names(i), 0, False)
 Check "open " & modes(i)
 Set sheet = book.Worksheets(1)
 Set area = sheet.Range("A1").CurrentRegion
 qty = 0 : observation = 0
 For col = 1 To area.Columns.Count
  If sheet.Cells(1,col).Value2 = "Cantidad" Then qty = col
  If sheet.Cells(1,col).Value2 = "Observaci" & ChrW(243) & "n" Then observation = col
 Next
 beforeCount = book.Worksheets.Count
 If modes(i) = "editables" Then
  sheet.Cells(2,qty).Value2 = 7
  sheet.Cells(2,observation).Value2 = "Editado en aceptaci" & ChrW(243) & "n"
 End If
 If modes(i) = "concurrencia" Then sheet.Cells(2,qty).Value2 = 9
 If modes(i) = "sort" Then
  area.Sort sheet.Cells(1,3), 1, , , , , , 1
  Check "sort"
  If sheet.Cells(2,1).Value2 <> "excel_acceptance_v1_retiro_0" Then Fail "sort did not move identity with its row"
 End If
 If modes(i) = "filter" Then
  area.AutoFilter qty, ">=3"
  Check "filter"
 End If
 If modes(i) = "paste" Then
  sheet.Cells(2,qty).Copy
  sheet.Cells(2,qty).PasteSpecial -4163
  app.CutCopyMode = False
  Check "value paste"
 End If
 Check "mutate " & modes(i)
 hidden = 0
 For row = 2 To area.Rows.Count
  If sheet.Rows(row).Hidden Then hidden = hidden + 1
 Next
 If modes(i) = "filter" And hidden <> 2 Then Fail "filter hidden rows expected 2"
 If modes(i) <> "plantilla" Then
  Set manifest = book.Worksheets("__opco_round_trip")
  If manifest.Visible <> 2 Then Fail "signed sheet no longer veryHidden"
  If sheet.Cells(2,1).Comment Is Nothing Then Fail "identity note missing"
  If Len(sheet.Cells(2,2).Value2) = 0 Then Fail "version missing"
 End If
 Check "metadata " & modes(i)
 book.SaveAs output & "\" & modes(i) & ".xlsx", 51
 Check "save " & modes(i)
 book.Close False
 Check "close " & modes(i)
 Set book = app.Workbooks.Open(output & "\" & modes(i) & ".xlsx", 0, True)
 Check "reopen " & modes(i)
 afterCount = book.Worksheets.Count
 If beforeCount <> afterCount Then Fail "worksheet count changed"
 If modes(i) <> "plantilla" Then
  If book.Worksheets("__opco_round_trip").Visible <> 2 Then Fail "metadata visibility changed on save"
  If book.Worksheets(1).Cells(2,1).Comment Is Nothing Then Fail "identity note lost on save"
 End If
 Check "reopened metadata " & modes(i)
 WScript.Echo "SAVED=" & modes(i) & ";SHEETS=" & afterCount & ";HIDDEN_ROWS=" & hidden
 book.Close False
 Check "final close " & modes(i)
 Set book = Nothing
Next
app.Quit
Check "quit"
Set app = Nothing
WScript.Echo "NATIVE_EXCEL_COMPLETE=9"
Sub Check(stage)
 If Err.Number <> 0 Then
  Dim msg
  msg = stage & ": " & Err.Number & " " & Err.Description
  Fail msg
 End If
End Sub
Sub Fail(message)
 WScript.Echo "FAILED=" & message
 On Error Resume Next
 If Not book Is Nothing Then book.Close False
 If Not app Is Nothing Then app.Quit
 WScript.Quit 2
End Sub
