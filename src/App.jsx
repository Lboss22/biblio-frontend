import { useEffect, useState } from "react";
import axios from "axios";
import JSZip from "jszip";
import imageCompression from "browser-image-compression";

const API = import.meta.env.VITE_API_URL || "http://localhost:10000";
const FILIERES = [
  { value: "medecine", label: "Médecine" },
  { value: "pharmacie", label: "Pharmacie" }
];
const ANNEES = Array.from({ length: 8 }, (_, i) => i + 1);

// seuil (en octets) au-dessus duquel on compresse/zippe : 5 MB
const ZIP_THRESHOLD = 5 * 1024 * 1024;

function niceSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(2) + " MB";
}

export default function App() {
  const [filiere, setFiliere] = useState("medecine");
  const [annee, setAnnee] = useState(1);
  const [docs, setDocs] = useState([]);
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState("");

  const fetchDocs = async () => {
    try {
      setMessage("");
      const res = await axios.get(`${API}/api/docs`, { params: { filiere, annee } });
      setDocs(res.data);
    } catch (err) {
      console.error(err);
      setDocs([]);
      setMessage(err?.response?.data?.error || "Erreur lors du chargement des documents.");
    }
  };

  useEffect(() => {
    fetchDocs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filiere, annee]);

  const prepareFileToUpload = async (file) => {
    // Si c'est une image, on la compresse d'abord (optionnel)
    let processedFile = file;

    try {
      if (file.type.startsWith("image/")) {
        const options = { maxSizeMB: 1, maxWidthOrHeight: 1920, useWebWorker: true };
        const compressed = await imageCompression(file, options);
        // si compression efficace on garde compressed
        if (compressed.size < file.size) processedFile = compressed;
      }

      // Si après traitement le fichier est gros, on zippe (JSZip - deflate max)
      if (processedFile.size > ZIP_THRESHOLD) {
        const zip = new JSZip();
        zip.file(file.name, processedFile);
        const zippedBlob = await zip.generateAsync(
          { type: "blob", compression: "DEFLATE", compressionOptions: { level: 9 } }
        );
        // créer un File pour garder le filename + extension .zip
        const zipFile = new File([zippedBlob], `${file.name}.zip`, { type: "application/zip" });
        return { uploadFile: zipFile, originalName: file.name, zipped: true };
      } else {
        // pas besoin de zipper
        return { uploadFile: processedFile, originalName: file.name, zipped: false };
      }
    } catch (err) {
      console.error("Erreur préparation fichier:", err);
      // fallback : envoyer le fichier original
      return { uploadFile: file, originalName: file.name, zipped: false };
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file) return setMessage("Sélectionne un fichier avant d'uploader.");
    if (!title) return setMessage("Donne un titre au document.");
    setUploading(true);
    setProgress(0);
    setMessage("");

    try {
      const { uploadFile, originalName, zipped } = await prepareFileToUpload(file);

      const fd = new FormData();
      fd.append("file", uploadFile);
      fd.append("filiere", filiere);
      fd.append("annee", annee);
      fd.append("title", title);
      fd.append("author", author || ""); // facultatif
      // on peut envoyer info si zippé (backend n'en a pas besoin mais utile)
      fd.append("originalFilename", originalName);
      fd.append("zipped", zipped ? "1" : "0");

      await axios.post(`${API}/api/upload`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total) {
            const p = Math.round((progressEvent.loaded * 100) / progressEvent.total);
            setProgress(p);
          }
        },
        timeout: 10 * 60 * 1000 // 10 minutes si gros fichier
      });

      setMessage("Fichier uploadé ✔");
      setFile(null);
      setTitle("");
      setAuthor("");
      setProgress(0);
      // recharger la liste
      fetchDocs();
    } catch (err) {
      console.error(err);
      setMessage(err?.response?.data?.error || "Erreur lors de l'upload.");
      setProgress(0);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div style={{
      maxWidth: 980, margin: "30px auto", padding: 20,
      fontFamily: "Inter, Arial, sans-serif", background: "linear-gradient(180deg,#ffffff, #f7fbff)", borderRadius: 12
    }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <h1 style={{ margin: 0 }}>📚 Bibliothèque Virtuelle</h1>
        <div style={{ color: "#666", fontSize: 14 }}>Créé par <strong>Loic Nikiema</strong></div>
      </header>

      <section style={{ marginTop: 18, padding: 16, borderRadius: 10, boxShadow: "0 6px 18px rgba(20,40,80,0.06)" }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12 }}>
          <label>
            Filière:
            <select value={filiere} onChange={(e) => setFiliere(e.target.value)} style={{ marginLeft: 8 }}>
              {FILIERES.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </label>

          <label>
            Année:
            <select value={annee} onChange={(e) => setAnnee(Number(e.target.value))} style={{ marginLeft: 8 }}>
              {ANNEES.map(a => <option key={a} value={a}>{a}ère</option>)}
            </select>
          </label>
        </div>

        <hr />

        <h2 style={{ marginTop: 12 }}>Déposer un document</h2>
        <form onSubmit={handleUpload} style={{ display: "grid", gap: 8 }}>
          <input
            type="text"
            placeholder="Titre du document"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            style={{ padding: 8 }}
          />
          <input
            type="text"
            placeholder="Auteur (optionnel)"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            style={{ padding: 8 }}
          />

          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <input
              type="file"
              onChange={(e) => setFile(e.target.files[0] || null)}
              accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.zip,.png,.jpg,.jpeg"
            />
            <div style={{ fontSize: 13, color: "#444" }}>
              {file ? `${file.name} — ${niceSize(file.size)}` : "Aucun fichier sélectionné"}
            </div>
            <button type="submit" disabled={uploading} style={{ marginLeft: "auto", padding: "8px 14px" }}>
              {uploading ? `Uploading ${progress}%` : "Uploader"}
            </button>
          </div>
        </form>

        {uploading && (
          <div style={{ marginTop: 8 }}>
            <div style={{ height: 8, background: "#eee", borderRadius: 6 }}>
              <div style={{ width: `${progress}%`, height: "100%", background: "#2d6cdf", borderRadius: 6 }} />
            </div>
            <div style={{ fontSize: 12, color: "#666", marginTop: 6 }}>{progress}%</div>
          </div>
        )}

        {message && <div style={{ marginTop: 10, color: message.startsWith("Erreur") ? "crimson" : "green" }}>{message}</div>}
      </section>

      <section style={{ marginTop: 20 }}>
        <h2>Documents — {filiere} — année {annee}</h2>
        {docs.length === 0 ? (
          <p>Aucun document.</p>
        ) : (
          <ul style={{ paddingLeft: 0, listStyle: "none" }}>
            {docs.map(d => (
              <li key={d.id} style={{
                padding: 12, marginBottom: 10, borderRadius: 10,
                boxShadow: "0 6px 14px rgba(30,40,60,0.04)", display: "flex", justifyContent: "space-between", alignItems: "center"
              }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{d.title || d.filename}</div>
                  <div style={{ fontSize: 13, color: "#555" }}>{d.filename} — {d.author || "Inconnu"}</div>
                  <div style={{ fontSize: 12, color: "#777" }}>Uploadé le {new Date(d.uploadDate).toLocaleString()}</div>
                </div>
                <div>
                  <a href={`${API}/api/docs/${d.id}/download`} style={{ marginRight: 12 }}>Télécharger</a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer style={{ marginTop: 20, textAlign: "center", color: "#666" }}>
        Créé par Loic Nikiema
      </footer>
    </div>
  );
}

