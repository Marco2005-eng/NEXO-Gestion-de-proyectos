$taskDir = $PSScriptRoot
$taskWord = New-Object -ComObject Word.Application
$taskWord.Visible = $false
$taskWord.DisplayAlerts = 0
try {
 $taskDoc = $taskWord.Documents.Open((Join-Path $taskDir 'Informe_final_Encuentralo_individual.docx'))
 $null = $taskDoc.Fields.Update()
 foreach ($taskToc in $taskDoc.TablesOfContents) { $taskToc.Update() }
 $taskDoc.Repaginate()
 $taskDoc.Save()
 $taskDoc.ExportAsFixedFormat((Join-Path $taskDir 'informe.pdf'), 17)
 Write-Output ('Páginas: ' + $taskDoc.ComputeStatistics(2))
 $taskDoc.Close(0)
} finally { $taskWord.Quit() }
