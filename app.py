import flask
from flask import Flask, render_template, request, jsonify
import numpy as np
import cv2
import piexif
from skimage import measure
from skimage.segmentation import watershed
from skimage.feature import peak_local_max
from scipy import ndimage as ndi
from scipy import stats as sp_stats
import base64
import traceback
import math

app = Flask(__name__)

# --- (NEW) Wentworth Scale Helper Functions ---
def mm_to_phi(mm):
    """Converts a diameter in millimeters to the phi scale."""
    if mm <= 0:
        return float('nan') # Avoid math domain error for non-positive diameters
    return -math.log2(mm)

def mm_to_wentworth_class(mm):
    """Classifies a diameter in mm into its Wentworth size class."""
    if mm >= 256: return "Boulder"
    if mm >= 64: return "Cobble"
    if mm >= 4: return "Pebble"
    if mm >= 2: return "Granule"
    if mm >= 1: return "Very Coarse Sand"
    if mm >= 0.5: return "Coarse Sand"
    if mm >= 0.25: return "Medium Sand"
    if mm >= 0.125: return "Fine Sand"
    if mm >= 0.0625: return "Very Fine Sand"
    if mm >= 0.0039: return "Silt"
    if mm > 0: return "Clay"
    return "Undefined"

# --- Helper Functions ---
def base64_to_cv2_image(base64_string):
    if "base64," in base64_string:
        base64_string = base64_string.split("base64,")[1]
    img_data = base64.b64decode(base64_string)
    np_arr = np.frombuffer(img_data, np.uint8)
    return cv2.imdecode(np_arr, cv2.IMREAD_COLOR), img_data

def cv2_image_to_base64(img):
    _, buffer = cv2.imencode('.jpg', img)
    return base64.b64encode(buffer).decode('utf-8')

def extract_gps_info(image_bytes):
    try:
        exif_dict = piexif.load(image_bytes)
        gps = exif_dict.get('GPS')
        if not gps: return None, None
        def dms_to_dd(dms, ref):
            degrees = dms[0][0] / dms[0][1]
            minutes = dms[1][0] / dms[1][1]
            seconds = dms[2][0] / dms[2][1]
            dd = degrees + minutes / 60.0 + seconds / 3600.0
            if ref in ['S', 'W']: dd *= -1
            return dd
        lat = dms_to_dd(gps[piexif.GPSIFD.GPSLatitude], gps[piexif.GPSIFD.GPSLatitudeRef].decode())
        lon = dms_to_dd(gps[piexif.GPSIFD.GPSLongitude], gps[piexif.GPSIFD.GPSLongitudeRef].decode())
        return lat, lon
    except Exception:
        return None, None

def create_geojson_content(lat, lon, stats):
    if lat is None or lon is None: return None
    properties = { "D10_mm": stats['d10'], "D50_mm": stats['d50'], "D90_mm": stats['d90'], "Mean_mm": stats['mean_diameter_mm'], "Sorting_StdDev": stats['sorting_std_dev'], "Grain_Count": stats['grain_count'] }
    feature = { "type": "Feature", "geometry": { "type": "Point", "coordinates": [lon, lat] }, "properties": properties }
    return str({ "type": "FeatureCollection", "features": [feature] })

def create_kml_content(lat, lon, stats):
    if lat is None or lon is None: return None
    return f"""<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>SandScope Analysis</name><Placemark><name>Sample Location</name><description><![CDATA[<b>D50:</b> {stats['d50']:.3f} mm<br><b>Mean Size:</b> {stats['mean_diameter_mm']:.3f} mm<br><b>Grain Count:</b> {stats['grain_count']}]]></description><Point><coordinates>{lon},{lat},0</coordinates></Point></Placemark></Document></kml>"""

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/analyze', methods=['POST'])
def analyze():
    try:
        data = request.json
        image, raw_image_bytes = base64_to_cv2_image(data['image'])
        live_location = data.get('liveLocation')
        sample_id = data.get('sampleId', 'unnamed_sample')

        lat, lon = None, None
        if live_location and live_location.get('lat') is not None:
            lat, lon = live_location['lat'], live_location['lon']
        else:
            lat, lon = extract_gps_info(raw_image_bytes)

        pixel_length = float(data['pixelLength'])
        real_length_mm = float(data['realLengthMM'])
        if real_length_mm <= 0:
            return jsonify({"error": "Real world length must be a positive number."}), 200
        pixels_per_mm = pixel_length / real_length_mm

        # --- Image Processing Pipeline ---
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        blur = cv2.GaussianBlur(gray, (5, 5), 0)
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25))
        tophat = cv2.morphologyEx(blur, cv2.MORPH_TOPHAT, kernel)
        _, thresh = cv2.threshold(tophat, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        kernel2 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        cleaned = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, kernel2, iterations=2)
        dist_transform = cv2.distanceTransform(cleaned, cv2.DIST_L2, 5)
        _, sure_fg = cv2.threshold(dist_transform, 0.4 * dist_transform.max(), 255, 0)
        sure_fg = np.uint8(sure_fg)
        unknown = cv2.subtract(cleaned, sure_fg)
        _, markers = cv2.connectedComponents(sure_fg)
        markers = markers + 1
        markers[unknown == 255] = 0
        watershed_image = cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)
        markers = cv2.watershed(watershed_image, markers)
        output_image = image.copy()
        
        # --- Measurement ---
        labels = measure.label(markers, background=0, connectivity=2)
        props = measure.regionprops(labels)
        diameters_mm = []
        min_area_pixels = 30
        for p in props:
            if p.area < min_area_pixels: continue
            d_eq_mm = 2.0 * math.sqrt(p.area / math.pi) / pixels_per_mm
            diameters_mm.append(d_eq_mm)
            particle_mask = np.zeros(gray.shape, dtype="uint8")
            particle_mask[labels == p.label] = 255
            contours, _ = cv2.findContours(particle_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            if contours:
                cv2.drawContours(output_image, contours, -1, (0, 255, 0), 1)

        if not diameters_mm:
            return jsonify({"error": "No grains could be detected. The image may be out of focus, have poor lighting, or lack contrast."}), 200

        # --- (UPGRADED) Statistics & Wentworth Analysis ---
        arr = np.array(diameters_mm)
        d10, d50, d90 = np.percentile(arr, [10, 50, 90])
        mean_val = arr.mean()
        
        summary_stats = { "d10": d10, "d50": d50, "d90": d90, "mean_diameter_mm": mean_val, "sorting_std_dev": arr.std(), "skewness": sp_stats.skew(arr), "grain_count": len(arr) }
        
        wentworth_analysis = {
            "d10_phi": mm_to_phi(d10), "d10_class": mm_to_wentworth_class(d10),
            "d50_phi": mm_to_phi(d50), "d50_class": mm_to_wentworth_class(d50),
            "d90_phi": mm_to_phi(d90), "d90_class": mm_to_wentworth_class(d90),
            "mean_phi": mm_to_phi(mean_val), "mean_class": mm_to_wentworth_class(mean_val),
            "overall_sample_class": mm_to_wentworth_class(d50),
        }
        
        class_names = ["Granule", "Very Coarse Sand", "Coarse Sand", "Medium Sand", "Fine Sand", "Very Fine Sand", "Silt", "Clay"]
        class_counts = {name: 0 for name in class_names}
        for d in arr:
            cls = mm_to_wentworth_class(d)
            if cls in class_counts:
                class_counts[cls] += 1
        
        total_grains = len(arr) if len(arr) > 0 else 1
        distribution = { cls: (count / total_grains) * 100 for cls, count in class_counts.items() if count > 0 }
        wentworth_analysis["distribution"] = distribution
        
        # --- Response Generation ---
        hist, bin_edges = np.histogram(arr, bins=15)
        response_data = {
            "success": True, "sample_id": sample_id, "gps": {"lat": lat, "lon": lon},
            "summary_stats": summary_stats, "wentworth_analysis": wentworth_analysis,
            "visualization_image": f"data:image/jpeg;base64,{cv2_image_to_base64(output_image)}",
            "distribution_data": {"labels": [f"{edge:.3f}" for edge in bin_edges[:-1]], "values": hist.tolist()},
            "raw_data": [{"diameter_mm": d} for d in arr],
            "geojson_data": create_geojson_content(lat, lon, summary_stats),
            "kml_data": create_kml_content(lat, lon, summary_stats)
        }
        return jsonify(response_data)
        
    except Exception as e:
        print("--- SERVER ERROR ---")
        traceback.print_exc()
        print("--------------------")
        return jsonify({"error": "An unexpected server error occurred during analysis. Please check the server console for details."}), 500

if __name__ == '__main__':
    app.run(debug=True)