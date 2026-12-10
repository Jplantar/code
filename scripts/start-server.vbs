' Starts the TVET Certification server in the background with no console window.
Option Explicit

Dim shell, fso, scriptDir, projectDir
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
projectDir = fso.GetParentFolderName(scriptDir)

shell.Run "cmd /c """ & projectDir & "\scripts\start-server.cmd""", 0, False
