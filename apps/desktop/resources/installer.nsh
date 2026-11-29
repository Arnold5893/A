!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!ifndef BUILD_UNINSTALLER
  Var AShortcutCheckbox
  Var AShortcutState
!endif

!macro customPageAfterChangeDir
  Page custom AShortcutPageCreate AShortcutPageLeave
!macroend

!ifndef BUILD_UNINSTALLER
Function AShortcutPageCreate
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateCheckbox} 0 12u 100% 14u "创建桌面快捷方式"
  Pop $AShortcutCheckbox
  ${NSD_Check} $AShortcutCheckbox
  nsDialogs::Show
FunctionEnd

Function AShortcutPageLeave
  ${NSD_GetState} $AShortcutCheckbox $AShortcutState
FunctionEnd
!endif

!macro customInstall
  ${If} $AShortcutState == ${BST_CHECKED}
    CreateShortCut "$DESKTOP\A.lnk" "$INSTDIR\A.exe"
  ${EndIf}
!macroend

!macro customUnInstall
  Delete "$DESKTOP\A.lnk"
!macroend
