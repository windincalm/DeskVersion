Option Explicit
' Edge / Chrome 外壳备用启动器
' 只有在 DeskVersion.exe（WebView2 宿主）打不开时用这个：
' 用浏览器的 --app 模式开独立窗口，能跑，但任务栏图标是浏览器的，会和浏览器混在一起。
'
' 关键点：--app 后面必须是合法 URL。直接塞含中文的 Windows 路径时，
' 浏览器会把它当成搜索词，于是开出一个“新建标签页”。所以这里把路径
' 按 UTF-8 做百分号编码，拼成 file:/// URL。

Dim fso, sh, base, html, browser, url, args, candidates, p

Set fso = CreateObject("Scripting.FileSystemObject")
Set sh  = CreateObject("WScript.Shell")

base = fso.GetParentFolderName(WScript.ScriptFullName)
html = base & "\DeskVersion.html"

If Not fso.FileExists(html) Then
  MsgBox "同目录下找不到 DeskVersion.html" & vbCrLf & "请把本启动器和 HTML 放在一起。", 16, "DeskVersion"
  WScript.Quit 1
End If

Function PctEncode(path)
  Dim i, ch, code, out
  out = ""
  For i = 1 To Len(path)
    ch = Mid(path, i, 1)
    code = AscW(ch)
    If code < 0 Then code = code + 65536
    If (code >= 48 And code <= 57) Or (code >= 65 And code <= 90) _
       Or (code >= 97 And code <= 122) _
       Or ch = "/" Or ch = "." Or ch = "-" Or ch = "_" Or ch = ":" Then
      out = out & ch
    ElseIf code < 128 Then
      out = out & "%" & Right("0" & Hex(code), 2)
    ElseIf code < 2048 Then
      out = out & "%" & Right("0" & Hex(192 + Int(code / 64)), 2) _
                & "%" & Right("0" & Hex(128 + (code Mod 64)), 2)
    Else
      out = out & "%" & Right("0" & Hex(224 + Int(code / 4096)), 2) _
                & "%" & Right("0" & Hex(128 + Int((code Mod 4096) / 64)), 2) _
                & "%" & Right("0" & Hex(128 + (code Mod 64)), 2)
    End If
  Next
  PctEncode = out
End Function

url = "file:///" & PctEncode(Replace(html, "\", "/"))

browser = ""
candidates = Array( _
  sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe", _
  sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe", _
  sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Google\Chrome\Application\chrome.exe", _
  sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Google\Chrome\Application\chrome.exe" )

For Each p In candidates
  If browser = "" Then
    If fso.FileExists(p) Then browser = p
  End If
Next

If browser = "" Then
  sh.Run """" & html & """", 1, False
  WScript.Quit 0
End If

args = "--app=""" & url & """" _
     & " --window-size=1440,900" _
     & " --no-first-run --no-default-browser-check" _
     & " --user-data-dir=""" & base & "\edge-profile"""

sh.Run """" & browser & """ " & args, 1, False
