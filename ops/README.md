# BevDist deployment on a Windows 11 Surface

This setup runs the browser app, Express API, and PostgreSQL on the same Surface. It binds the API to `127.0.0.1`, so other Wi-Fi devices cannot connect to it. The Windows machine only needs Node.js and PostgreSQL. The web files are built on the Surface from the checked-out source.

## 1. Build the web app on the Surface

After cloning, build the frontend in PowerShell:

```powershell
Set-Location "C:\Users\MilaStore\Documents\BevDist\mobileFrontend"
npm.cmd ci --include=dev
$env:EXPO_PUBLIC_API_URL = 'http://127.0.0.1:5000'
npx.cmd expo export --platform web
```

For subsequent updates, use the updater below; it builds the frontend automatically.

## 2. Prepare the Surface

1. Install Node.js LTS and PostgreSQL 15. Keep the PostgreSQL administrator password available during setup.
2. Clone the private repository to a stable folder, for example `C:\BevDist`.
3. Build the frontend in the clone as shown above (adjust the path if needed).
4. Open PowerShell in the repository folder and run:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\ops\setup-server.ps1
```

The script locates folders relative to itself, creates the `bevdist_app` database role and `bevdist_db` database if they do not exist, writes `mobileBackend\.env` with a generated JWT secret, installs backend dependencies, checks the DB connection, and runs migrations. It does not overwrite an existing `.env`, database, or database owner. If you already have a database with a different owner, stop and review it in pgAdmin before continuing.

When prompted, provide the PostgreSQL administrator password and set a strong database-role password. The POS user password is created separately in step 3.

## 3. Create the POS login and start the server

From the same repository folder:

```powershell
Set-Location .\mobileBackend
npm run user:create -- junemel
Set-Location ..
.\ops\manage-server.ps1 -Action start
```

Open **http://127.0.0.1:5000** on the Surface and sign in. The API health check is **http://127.0.0.1:5000/health**.

Useful server commands, from the repository folder:

```powershell
.\ops\manage-server.ps1 -Action status
.\ops\manage-server.ps1 -Action restart
.\ops\manage-server.ps1 -Action stop
```

To start the API automatically whenever the Surface user signs in:

```powershell
.\ops\manage-server.ps1 -Action install-startup
```

The manager writes logs to `%LOCALAPPDATA%\BevDist\logs`. Keep the Surface plugged in and configure Windows power settings so it does not sleep during business hours.

## Update an existing Surface installation

Push the intended commits from the development Mac first. Close the POS browser and run on the Surface:

```powershell
Set-Location "C:\Users\MilaStore\Documents\BevDist"
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
git pull --ff-only
.\ops\update-server.ps1
```

The initial pull obtains the updater the first time. After it is available, future updates only need the location, execution-policy, and script commands; the script pulls updates itself.

The updater checks for tracked local changes, fetches Git updates, stops the managed API, refuses to continue if port 5000 is still occupied, creates a local database backup, pulls with `--ff-only`, installs backend/frontend dependencies with `npm.cmd ci`, checks the database, builds the frontend with the local API URL, runs `npm.cmd run db:migrate`, publishes the complete web build, starts the API, and checks API/database health. Pending migrations run automatically; already-applied migrations are checked and skipped by the migration runner.

Keep the POS closed throughout the update. The prior web build is retained in `%LOCALAPPDATA%\BevDist\web-previous`. Backups are stored in `%LOCALAPPDATA%\BevDist\backups`. If a step fails, resolve its error before using the POS or rerunning. The updater does not automatically roll back code or the database, and failures after stopping the API can leave it offline. Logs are in `%LOCALAPPDATA%\BevDist\logs`.

If the intended commit has already been pulled and you want to deploy it without another network pull:

```powershell
.\ops\update-server.ps1 -SkipPull
```

After success, open **http://127.0.0.1:5000**, press **Ctrl+F5**, sign in, and verify inventory/invoice data. This updater is for an existing installation; use the setup procedure above on a new Surface.

## Invoice printing and inventory summary (migration 032)

Deploy with the existing updater above. It backs up the database before applying the new migration; no manual SQL or production data reset is needed. For a manually managed development database, run `npm run db:migrate` from `mobileBackend` after configuring the intended database connection. Never run test-data reset scripts against the client database.

On the Surface:

1. Open Invoices, choose an invoice, and check **Prepare paper size** directly above the export controls. The recommended size is based on product count and measured layout; the operator can choose a different size. PDF export is blocked if the content cannot fit readably.
2. Choose **Print Invoice** to open the system print dialog directly, or choose **Export PDF** and open the downloaded file in a PDF viewer. Select the Brother DCP-L2640DW, the matching custom paper size and Portrait orientation, and **Actual size / 100%** (not Fit or Shrink); for direct browser printing, turn off browser headers and footers. Invoice dimensions are width × height, with a 0.125-inch top margin for Small and Medium and a 0.25-inch top margin for Large, 0.25-inch left margin and 0.75-inch bottom/right margins (right margin reserved for handwritten notes). All three invoice sizes are portrait: Small 4.25 × 5.00 inches, Medium 4.25 × 5.50 inches, Large 4.25 × 6.00 inches. Set browser margins to None. The document margins do not eliminate the printer's hardware non-printable area; check actual edge clipping before deployment. Main text defaults to a maximum of 9.5 pt (approximately 0.132 inch) and secondary text (store/contact, invoice/date, quantity/price headings and values, adjustment amounts) defaults to 7.125 pt (approximately 0.099 inch). Both reduce proportionally as necessary to a minimum of 8 pt and 6 pt respectively; the fit checks horizontal space as well as vertical space, shrinking before wrapping labels. Store contact numbers and invoice number/date remain on single lines; unusually long customer or product names may wrap as a last resort. Check actual print readability on dense invoices. The customer is centered on a separate line, the product column receives approximately 60% of the printable width with quantity and price columns sized to their actual values, prices are right aligned, and a short rule separates the bold final total. PDF text uses standard Helvetica and Western Latin encoding; unsupported characters trigger an export error rather than silently disappearing.
3. Printer compatibility: Brother's specifications list a manual-feed custom paper width of 3–8.5 inches and length of 5–14 inches. All three revised portrait invoice sizes and Letter fall within the published dimensional limits, but actual driver availability, non-printable hardware margins, media weight and reliable feeding must still be tested. Do not feed unsupported media. See [Brother paper specifications](https://support.brother.com/g/b/faqend.aspx?c=us&faqid=faq00000080_063&lang=en&prod=dcpl2640dw_us_as) or the model-specific Brother online user guide.
4. After submitting a direct print job, select **Mark as Printed** in the application confirmation dialog. Choose Cancel if you cancelled the print dialog; an unprinted invoice will remain Not Printed. Physical print completion is not checked. After successful PDF/Excel export, the invoice should also show **Printed** without the extra confirmation. Reload the app and verify that the flag persists; combine date, payment and printing filters. A browser download handoff or completed native share counts as export, not proof of physical printing. If status saving fails after file creation, the app reports that separately. The full invoice number remains in the app; the PDF shows its short number and separate date. Final totals come from the server's existing rounding logic, with no printed rounding line.
5. On Inventory, choose **Inventory Summary**. The PDF contains all active products grouped into alphabetically ordered supplier tables with the supplier name as the left-column header and Quantity as the right-column header, preserving inventory order within each supplier. Quantities are physical stock (including zero and half cases), on a single Letter page. Large supplier sections repeat the supplier heading and column labels if continued into another column. Print at actual size on Letter. No product is excluded because of a screen filter. If one readable page is impossible, export reports an error rather than dropping rows.

Before accepting the release, check products-only and all deposit/return/previous-balance combinations, maximum-line invoices, manual paper override, failed export status, re-export, date/payment/printing filter combinations, and stock quantities against the live data. Verify the modal at desktop and mobile widths, including scrolling while the footer remains visible. Print a Small, Medium, Large and Letter proof on the actual printer and inspect edge clipping before accepting the invoice printing workflow.

## Split payments (migration 033)

Deploy with the same updater; it backs up the client database and applies migration 033 before publishing the web build. Existing receipts, balances, credit, and reporting remain unchanged. On a dispatched invoice or customer balance, select **Record payment**, then **Split Payment**, and enter positive amounts for at least two of Cash, GCash, and Bank Transfer. Leave unused methods blank or zero. Review the total and remaining balance before confirming. A single submission saves separate receipts together; the existing GCash and Bank Transfer histories use actual receipts, and dashboard sales continue to use invoice-applied amounts by method (excluding excess credit). Any overpayment follows the existing customer credit policy. If a balance remains, use **Record payment** again for a single or another split payment when the customer pays later.

Validate on a disposable development database before deploying. Check partial and full payments, split overpayment, retries, follow-up payments, payment histories and summary totals, and undispatched invoices. Never run database integration tests using the client's database credentials.

## 4. Back up and restore

Create a local custom-format backup:

```powershell
.\ops\backup-cloud.ps1
```

Backups go to `%LOCALAPPDATA%\BevDist\backups`. Cloud upload is optional and requires rclone to be installed and configured with a destination first:

```powershell
.\ops\backup-cloud.ps1 -CloudDestination 'myremote:BevDist'
```

The remote name is from your local rclone configuration. Use an rclone `crypt` remote if you want the cloud copy encrypted before upload. The script does not configure a cloud account or upload unless this parameter is supplied. Schedule the local backup command in Windows Task Scheduler, then test restoring a backup to a separate disposable database before relying on it.

For a daily local backup, open **Task Scheduler → Create Basic Task**, choose a daily trigger, and set the action to start `powershell.exe` with arguments:

```text
-NoProfile -ExecutionPolicy Bypass -File "C:\BevDist\ops\backup-cloud.ps1"
```

Replace `C:\BevDist` with the actual clone folder. Run the task under the same Windows account used to configure BevDist.

To restore, stop the API, provide the backup path, and type the exact database name when prompted:

```powershell
.\ops\manage-server.ps1 -Action stop
.\ops\restore-db.ps1 -BackupFilePath "$env:LOCALAPPDATA\BevDist\backups\bevdist_YYYYMMDD_HHMMSS.dump"
.\ops\manage-server.ps1 -Action start
```

Restore replaces matching database objects and data. Confirm the backup path and target database before proceeding.

## Important boundaries

- Keep `mobileBackend\.env` private and out of Git. The frontend bundle contains only the local API address, never database credentials or the JWT secret.
- If phones/tablets need access later, that is a separate LAN configuration: choose a stable Surface IP, update the frontend build URL, bind the API to the LAN, and add a narrowly scoped Windows Firewall rule. Do not change this single-device setup to `0.0.0.0` by default.
- Update the app on the Surface with `ops\update-server.ps1`; it builds `dist`, backs up the database, and applies pending migrations.
- These scripts do not install Windows software. Install Node.js and PostgreSQL first using their official installers.
