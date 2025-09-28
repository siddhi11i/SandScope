# SandScope 🔬
In Progress!
**A web-based tool for the automated, in-situ analysis of beach sand grain size distribution.**

SandScope is a full-stack application that transforms a standard smartphone into a scientific instrument for coastal research. It provides an end-to-end workflow to capture, calibrate, analyze, and report on sediment samples in the field, reducing a multi-hour laboratory process to under 4 minutes.

---

### Key Features ✨

*   📸 **Mobile-First Image Capture:** Use your phone's camera or upload existing images.
*   🛰️ **Live GPS Tagging:** Automatically captures and embeds sample coordinates.
*   📏 **Interactive On-Screen Calibration:** Use any object of a known size (like a coin) to set the image scale for scientific accuracy.
*   🧠 **Advanced CV Pipeline:** Uses OpenCV and Scikit-image to correct for lighting, segment touching grains, and measure thousands of particles.
*   🚀 **Optimized for Speed:** Client-side image resizing reduces upload data by over 90%.
*   📊 **Comprehensive Reporting:** Generates an instant, professional report with key metrics (D10, D50, D90), histograms, location maps, and downloadable data layers (PDF, CSV, GeoJSON, KML).

---

### Technology Stack 🛠️

*   **Backend:** Python, Flask, OpenCV, Scikit-image, NumPy, SciPy
*   **Frontend:** HTML5, CSS3, JavaScript (ES6+)
*   **Data Visualization:** Leaflet.js, Chart.js

---

### Setup and Installation ⚙️

To run this project locally, follow these steps:

1.  **Clone the repository:**
    ```bash
    git clone https://github.com/YOUR_USERNAME/sandscope.git
    cd sandscope
    ```

2.  **Create and activate a virtual environment:**
    ```bash
    # For macOS/Linux
    python3 -m venv venv
    source venv/bin/activate

    # For Windows
    python -m venv venv
    .\venv\Scripts\activate
    ```

3.  **Install the required dependencies:**
    ```bash
    pip install -r requirements.txt
    ```

4.  **Run the Flask application:**
    ```bash
    python app.py
    ```

5.  **Access the application:**
    Open your web browser and navigate to `http://127.0.0.1:5000`.

6.  **(Optional) To access from your phone:**
    Run the server with `python app.py --host=0.0.0.0` and navigate to your computer's local IP address (e.g., `http://192.168.1.10:5000`) on your phone's browser.

---