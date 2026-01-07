const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const db = require('../database');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const cognitiveServices = require('../services/cognitiveServices');

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/');
  },
  filename: (req, file, cb) => {
    const uniqueName = `${uuidv4()}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|gif/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);

    if (extname && mimetype) {
      return cb(null, true);
    }
    cb(new Error('Only image files are allowed'));
  }
});

// Upload photo (creator only)
router.post('/', authenticateToken, authorizeRole('creator'), upload.single('photo'), async (req, res) => {
  const { title, caption, location, people } = req.body;

  if (!req.file) {
    return res.status(400).json({ error: 'Photo file required' });
  }

  if (!title) {
    return res.status(400).json({ error: 'Title required' });
  }

  try {
    // Analyze image with AI if enabled
    let aiAnalysis = null;
    if (cognitiveServices.isEnabled) {
      console.log('🤖 Analyzing image with AI...');
      aiAnalysis = await cognitiveServices.analyzeImage(req.file.path);
    }

    // Prepare AI data for database
    const aiTags = aiAnalysis?.tags ? JSON.stringify(aiAnalysis.tags) : null;
    const aiDescription = aiAnalysis?.description || null;
    const facesDetected = aiAnalysis?.faceCount || 0;
    const colors = aiAnalysis?.colors ? JSON.stringify(aiAnalysis.colors) : null;

    db.run(
      'INSERT INTO photos (creator_id, title, caption, location, people, filename, file_path, ai_tags, ai_description, faces_detected, colors) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [req.user.id, title, caption || '', location || '', people || '', req.file.filename, req.file.path, aiTags, aiDescription, facesDetected, colors],
      function(err) {
        if (err) {
          return res.status(500).json({ error: 'Error saving photo' });
        }

        const response = {
          message: 'Photo uploaded successfully',
          photoId: this.lastID,
          filename: req.file.filename
        };

        // Include AI analysis in response if available
        if (aiAnalysis?.success) {
          response.aiAnalysis = {
            tags: aiAnalysis.tags.map(t => t.name),
            description: aiAnalysis.description,
            facesDetected: facesDetected,
            colors: aiAnalysis.colors
          };
        }

        res.status(201).json(response);
      }
    );
  } catch (error) {
    console.error('Error processing photo:', error);
    res.status(500).json({ error: 'Error processing photo' });
  }
});

// Get all photos (with optional search)
router.get('/', authenticateToken, (req, res) => {
  const { search } = req.query;
  let query = `
    SELECT p.*, u.username as creator_username,
           (SELECT AVG(rating) FROM ratings WHERE photo_id = p.id) as avg_rating,
           (SELECT COUNT(*) FROM ratings WHERE photo_id = p.id) as rating_count,
           (SELECT COUNT(*) FROM comments WHERE photo_id = p.id) as comment_count
    FROM photos p
    JOIN users u ON p.creator_id = u.id
  `;
  
  let params = [];

  if (search) {
    query += ` WHERE p.title LIKE ? OR p.caption LIKE ? OR p.location LIKE ? OR p.people LIKE ?`;
    const searchParam = `%${search}%`;
    params = [searchParam, searchParam, searchParam, searchParam];
  }

  query += ' ORDER BY p.created_at DESC';

  db.all(query, params, (err, photos) => {
    if (err) {
      return res.status(500).json({ error: 'Error fetching photos' });
    }
    res.json(photos);
  });
});

// Get single photo details
router.get('/:id', authenticateToken, (req, res) => {
  const { id } = req.params;

  db.get(
    `SELECT p.*, u.username as creator_username,
            (SELECT AVG(rating) FROM ratings WHERE photo_id = p.id) as avg_rating,
            (SELECT COUNT(*) FROM ratings WHERE photo_id = p.id) as rating_count
     FROM photos p
     JOIN users u ON p.creator_id = u.id
     WHERE p.id = ?`,
    [id],
    (err, photo) => {
      if (err) {
        return res.status(500).json({ error: 'Error fetching photo' });
      }
      if (!photo) {
        return res.status(404).json({ error: 'Photo not found' });
      }
      res.json(photo);
    }
  );
});

// Update photo metadata (creator only, own photos)
router.put('/:id', authenticateToken, authorizeRole('creator'), (req, res) => {
  const { id } = req.params;
  const { title, caption, location, people } = req.body;

  db.get('SELECT * FROM photos WHERE id = ?', [id], (err, photo) => {
    if (err) {
      return res.status(500).json({ error: 'Error fetching photo' });
    }
    if (!photo) {
      return res.status(404).json({ error: 'Photo not found' });
    }
    if (photo.creator_id !== req.user.id) {
      return res.status(403).json({ error: 'Not authorized to edit this photo' });
    }

    db.run(
      'UPDATE photos SET title = ?, caption = ?, location = ?, people = ? WHERE id = ?',
      [title || photo.title, caption || photo.caption, location || photo.location, people || photo.people, id],
      (err) => {
        if (err) {
          return res.status(500).json({ error: 'Error updating photo' });
        }
        res.json({ message: 'Photo updated successfully' });
      }
    );
  });
});

// Delete photo (creator only, own photos)
router.delete('/:id', authenticateToken, authorizeRole('creator'), (req, res) => {
  const { id } = req.params;

  db.get('SELECT * FROM photos WHERE id = ?', [id], (err, photo) => {
    if (err) {
      return res.status(500).json({ error: 'Error fetching photo' });
    }
    if (!photo) {
      return res.status(404).json({ error: 'Photo not found' });
    }
    if (photo.creator_id !== req.user.id) {
      return res.status(403).json({ error: 'Not authorized to delete this photo' });
    }

    db.run('DELETE FROM photos WHERE id = ?', [id], (err) => {
      if (err) {
        return res.status(500).json({ error: 'Error deleting photo' });
      }
      res.json({ message: 'Photo deleted successfully' });
    });
  });
});

module.exports = router;
