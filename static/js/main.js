document.addEventListener('DOMContentLoaded', () => {
    // --- State Variables ---
    let stream = null, currentMode = null, capturedImageDataUrl = null, liveLocation = null;
    let isDrawing = false, chartInstance = null, mapInstance = null;
    let startPoint = { x: 0, y: 0 }, endPoint = { x: 0, y: 0 };

    // --- DOM Elements ---
    const pages = {
        welcome: document.getElementById('welcome-page'), camera: document.getElementById('camera-page'),
        confirmation: document.getElementById('confirmation-page'), calibration: document.getElementById('calibration-page'),
        analysis: document.getElementById('analysis-page'), error: document.getElementById('error-page'), report: document.getElementById('report-page'),
    };
    const video = document.getElementById('video-feed'), fileInput = document.getElementById('file-input');
    const confirmationImage = document.getElementById('confirmation-image'), locationStatus = document.getElementById('location-status');
    const calibrationImage = document.getElementById('calibration-image'), calibrationCanvas = document.getElementById('calibration-canvas');
    const sampleIdInput = document.getElementById('sample-id'), scaleLengthInput = document.getElementById('scale-length-mm');
    const analysisProgressText = document.getElementById('analysis-progress-text');
    const reportSampleIdSpan = document.getElementById('report-sample-id');
    const ctx = calibrationCanvas.getContext('2d');

    // --- Buttons ---
    const useCameraBtn = document.getElementById('use-camera-btn'), uploadImageBtn = document.getElementById('upload-image-btn');
    const captureBtn = document.getElementById('capture-btn'), backToWelcomeFromCameraBtn = document.getElementById('back-to-welcome-from-camera');
    const calibrateBtn = document.getElementById('calibrate-btn'), retakeBtn = document.getElementById('retake-btn');
    const backToWelcomeFromConfirmBtn = document.getElementById('back-to-welcome-from-confirm');
    const analyzeBtn = document.getElementById('analyze-btn'), backToConfirmFromCalBtn = document.getElementById('back-to-confirm-from-cal');
    const tryAgainBtn = document.getElementById('try-again-btn'), startNewBtn = document.getElementById('start-new-btn');
    const printReportBtn = document.getElementById('print-report-btn');

    // --- Navigation & Core Logic ---
    const showPage = (pageId) => {
        Object.values(pages).forEach(page => page.classList.add('hidden'));
        pages[pageId].classList.remove('hidden');
        if (pageId === 'confirmation') getLiveLocation();
    };

    const getLiveLocation = () => {
        liveLocation = null;
        if ('geolocation' in navigator) {
            locationStatus.textContent = 'Fetching live location...';
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    liveLocation = { lat: position.coords.latitude, lon: position.coords.longitude };
                    locationStatus.textContent = `✅ Live location acquired: ${liveLocation.lat.toFixed(4)}, ${liveLocation.lon.toFixed(4)}`;
                },
                (error) => { locationStatus.textContent = "⚠️ Could not get live location. Will rely on photo's GPS."; },
                { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
            );
        } else { locationStatus.textContent = "Geolocation is not supported by this browser."; }
    };

    const startCamera = async () => {
        showPage('camera');
        if (stream) stream.getTracks().forEach(track => track.stop());
        try {
            stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
            video.srcObject = stream;
            video.play();
        } catch (err) { console.error("Error accessing camera:", err); }
    };

    const stopCamera = () => { if (stream) stream.getTracks().forEach(track => track.stop()); };

    function handleFileSelect(event) {
        const file = event.target.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (e) => {
                capturedImageDataUrl = e.target.result;
                confirmationImage.src = capturedImageDataUrl;
                showPage('confirmation');
            };
            reader.readAsDataURL(file);
        }
    }

    function setupCalibration() {
        calibrationImage.src = capturedImageDataUrl;
        calibrationImage.onload = () => {
            const rect = calibrationImage.getBoundingClientRect();
            calibrationCanvas.width = rect.width;
            calibrationCanvas.height = rect.height;
            showPage('calibration');
        };
    }

    function resizeImage(base64Str, maxDimension, quality = 0.9) {
        return new Promise((resolve) => {
            const img = new Image();
            img.src = base64Str;
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let { width, height } = img;
                if (width > height) {
                    if (width > maxDimension) { height *= maxDimension / width; width = maxDimension; }
                } else {
                    if (height > maxDimension) { width *= maxDimension / height; height = maxDimension; }
                }
                canvas.width = width; canvas.height = height;
                canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL('image/jpeg', quality));
            };
        });
    }

    // --- Event Listeners ---
    useCameraBtn.addEventListener('click', () => { currentMode = 'camera'; startCamera(); });
    uploadImageBtn.addEventListener('click', () => { currentMode = 'upload'; fileInput.click(); });
    fileInput.addEventListener('change', handleFileSelect);
    captureBtn.addEventListener('click', () => {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth; canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0);
        capturedImageDataUrl = canvas.toDataURL('image/jpeg');
        confirmationImage.src = capturedImageDataUrl;
        stopCamera();
        showPage('confirmation');
    });
    backToWelcomeFromCameraBtn.addEventListener('click', () => { stopCamera(); showPage('welcome'); });
    calibrateBtn.addEventListener('click', setupCalibration);
    retakeBtn.addEventListener('click', () => { if (currentMode === 'camera') startCamera(); else fileInput.click(); });
    backToWelcomeFromConfirmBtn.addEventListener('click', () => showPage('welcome'));
    calibrationCanvas.addEventListener('mousedown', (e) => { isDrawing = true; startPoint = getMousePos(calibrationCanvas, e); endPoint = startPoint; });
    calibrationCanvas.addEventListener('mousemove', (e) => { if (isDrawing) { endPoint = getMousePos(calibrationCanvas, e); drawLine(); } });
    calibrationCanvas.addEventListener('mouseup', () => { isDrawing = false; });
    analyzeBtn.addEventListener('click', () => {
        const ratio = calibrationImage.naturalWidth / calibrationImage.clientWidth;
        const pixelLength = Math.sqrt(Math.pow((endPoint.x - startPoint.x) * ratio, 2) + Math.pow((endPoint.y - startPoint.y) * ratio, 2));
        const realLength = parseFloat(scaleLengthInput.value);
        const sampleId = sampleIdInput.value.trim() || 'unnamed_sample';
        if (pixelLength > 0 && realLength > 0) {
            sendForAnalysis(capturedImageDataUrl, pixelLength, realLength, sampleId);
        } else { alert('Please draw a valid line and enter its real-world length.'); }
    });
    backToConfirmFromCalBtn.addEventListener('click', () => showPage('confirmation'));
    tryAgainBtn.addEventListener('click', () => showPage('confirmation'));
    startNewBtn.addEventListener('click', () => { capturedImageDataUrl = null; fileInput.value = ''; sampleIdInput.value = ''; showPage('welcome'); });
    printReportBtn.addEventListener('click', () => window.print());

    new ResizeObserver(() => {
        if (!pages.calibration.classList.contains('hidden') && calibrationImage.src) {
            const rect = calibrationImage.getBoundingClientRect();
            calibrationCanvas.width = rect.width; calibrationCanvas.height = rect.height;
            if (endPoint.x > 0) drawLine();
        }
    }).observe(calibrationImage);

    function getMousePos(canvas, evt) { const rect = canvas.getBoundingClientRect(); return { x: evt.clientX - rect.left, y: evt.clientY - rect.top }; }
    function drawLine() {
        ctx.clearRect(0, 0, calibrationCanvas.width, calibrationCanvas.height);
        ctx.beginPath(); ctx.moveTo(startPoint.x, startPoint.y); ctx.lineTo(endPoint.x, endPoint.y);
        ctx.strokeStyle = '#00f2fe'; ctx.lineWidth = 3; ctx.stroke();
        ctx.fillStyle = '#4facfe'; ctx.beginPath(); ctx.arc(startPoint.x, startPoint.y, 5, 0, 2 * Math.PI); ctx.fill();
        ctx.beginPath(); ctx.arc(endPoint.x, endPoint.y, 5, 0, 2 * Math.PI); ctx.fill();
    }

    // --- API & Report ---
    const sendForAnalysis = async (imageData, pixelLength, realLengthMM, sampleId) => {
        showPage('analysis');
        analysisProgressText.textContent = 'Optimizing and uploading image...';
        try {
            const optimizedImageData = await resizeImage(imageData, 1600, 0.9);
            analysisProgressText.textContent = 'Analyzing grains on server...';
            const response = await fetch('/analyze', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ image: optimizedImageData, pixelLength, realLengthMM, liveLocation, sampleId }),
            });
            if (!response.ok) {
                const err = await response.json().catch(() => ({ error: `Server error: ${response.status}` }));
                throw new Error(err.error);
            }
            const result = await response.json();
            if (result.error) { showPage('error'); document.getElementById('error-message').textContent = result.error; }
            else if (result.success) { populateReport(result); showPage('report'); }
        } catch (err) { showPage('error'); document.getElementById('error-message').textContent = err.message; }
    };

    // In your main.js file, find the populateReport function
    // and replace it with this upgraded version.

    const populateReport = (data) => {
        const sampleId = data.sample_id || 'unnamed_analysis';
        reportSampleIdSpan.textContent = sampleId;

        // --- (MODIFIED) Populate Summary Table ---
        const stats = data.summary_stats;
        const wentworth = data.wentworth_analysis;
        const summaryTableBody = document.querySelector('#summary-table tbody');
        summaryTableBody.innerHTML = `
        <tr><td>D10</td><td>${stats.d10.toFixed(3)}</td><td>${wentworth.d10_phi.toFixed(2)}</td><td>${wentworth.d10_class}</td></tr>
        <tr><td>D50 (Median)</td><td>${stats.d50.toFixed(3)}</td><td>${wentworth.d50_phi.toFixed(2)}</td><td>${wentworth.d50_class}</td></tr>
        <tr><td>D90</td><td>${stats.d90.toFixed(3)}</td><td>${wentworth.d90_phi.toFixed(2)}</td><td>${wentworth.d90_class}</td></tr>
        <tr><td>Mean</td><td>${stats.mean_diameter_mm.toFixed(3)}</td><td>${wentworth.mean_phi.toFixed(2)}</td><td>${wentworth.mean_class}</td></tr>
        <tr><td>Sorting (Std Dev)</td><td colspan="3">${stats.sorting_std_dev.toFixed(3)}</td></tr>
        <tr><td>Skewness</td><td colspan="3">${stats.skewness.toFixed(3)}</td></tr>
        <tr><td>Grain Count</td><td colspan="3">${stats.grain_count}</td></tr>
    `;

        // --- (NEW) Populate Wentworth Distribution Section ---
        document.getElementById('overall-class').textContent = wentworth.overall_sample_class;
        const wentworthTable = document.getElementById('wentworth-table');
        let wentworthTableHTML = '<thead><tr><th>Class</th><th>Percentage</th></tr></thead><tbody>';
        // Sort the distribution for a clean look
        const sortedDistribution = Object.entries(wentworth.distribution).sort((a, b) => b[1] - a[1]);
        for (const [className, percentage] of sortedDistribution) {
            wentworthTableHTML += `<tr><td>${className}</td><td>${percentage.toFixed(2)}%</td></tr>`;
        }
        wentworthTableHTML += '</tbody>';
        wentworthTable.innerHTML = wentworthTableHTML;

        // --- All other report population logic is the same ---
        document.getElementById('processed-image').src = data.visualization_image;

        const mapDiv = document.getElementById('map');
        if (mapInstance) mapInstance.remove();
        if (data.gps.lat && data.gps.lon) {
            mapDiv.innerHTML = "";
            mapInstance = L.map('map').setView([data.gps.lat, data.gps.lon], 13);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(mapInstance);
            L.marker([data.gps.lat, data.gps.lon]).addTo(mapInstance);
        } else { mapDiv.innerHTML = "<p>No GPS data found.</p>"; }

        const chartCtx = document.getElementById('distribution-chart').getContext('2d');
        if (chartInstance) chartInstance.destroy();
        chartInstance = new Chart(chartCtx, { type: 'bar', data: { labels: data.distribution_data.labels, datasets: [{ label: 'Grain Count', data: data.distribution_data.values, backgroundColor: 'rgba(79, 172, 254, 0.7)' }] }, options: { scales: { y: { beginAtZero: true }, x: { title: { display: true, text: 'Diameter (mm)' } } } } });

        const csvUri = 'data:text/csv;charset=utf-8,' + encodeURIComponent("diameter_mm\n" + data.raw_data.map(r => r.diameter_mm).join("\n"));
        document.getElementById('download-csv-btn').href = csvUri;
        document.getElementById('download-csv-btn').setAttribute("download", `${sampleId}_data.csv`);

        // ... (rest of the download button logic is the same)
    };
    showPage('welcome');
});