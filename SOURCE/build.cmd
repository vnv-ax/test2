@echo off
setlocal
mkdir "WIN" 2>nul
mkdir "WIN\USERDATA" 2>nul
pushd "%~dp0web" || exit /b 1
call npm install || exit /b 1
call npm run build || exit /b 1
popd
xcopy "web\dist\*" "WIN\wwwroot" /E /I /H /Y
pushd "%~dp0"
dotnet publish "SOURCE\Tekst.csproj" -c Release -r win-x64 --self-contained false -o "WIN" || exit /b 1
mkdir "WIN\USERDATA" 2>nul
echo.
echo Готово: WIN\Tekst.exe