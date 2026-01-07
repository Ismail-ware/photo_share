const express = require('express');
const router = express.Router();
const db = require('../database');
const { authenticateToken } = require('../middleware/auth');

// Add comment to a photo
router.post('/', authenticateToken, (req, res) => {
  const { photoId, comment } = req.body;

  if (!photoId || !comment) {
    return res.status(400).json({ error: 'Photo ID and comment required' });
  }

  // Check if photo exists
  db.get('SELECT id FROM photos WHERE id = ?', [photoId], (err, photo) => {
    if (err) {
      return res.status(500).json({ error: 'Error checking photo' });
    }
    if (!photo) {
      return res.status(404).json({ error: 'Photo not found' });
    }

    db.run(
      'INSERT INTO comments (photo_id, user_id, comment) VALUES (?, ?, ?)',
      [photoId, req.user.id, comment],
      function(err) {
        if (err) {
          return res.status(500).json({ error: 'Error adding comment' });
        }

        res.status(201).json({
          message: 'Comment added successfully',
          commentId: this.lastID
        });
      }
    );
  });
});

// Get comments for a photo
router.get('/:photoId', authenticateToken, (req, res) => {
  const { photoId } = req.params;

  db.all(
    `SELECT c.*, u.username
     FROM comments c
     JOIN users u ON c.user_id = u.id
     WHERE c.photo_id = ?
     ORDER BY c.created_at DESC`,
    [photoId],
    (err, comments) => {
      if (err) {
        return res.status(500).json({ error: 'Error fetching comments' });
      }
      res.json(comments);
    }
  );
});

// Delete comment (own comments only)
router.delete('/:id', authenticateToken, (req, res) => {
  const { id } = req.params;

  db.get('SELECT * FROM comments WHERE id = ?', [id], (err, comment) => {
    if (err) {
      return res.status(500).json({ error: 'Error fetching comment' });
    }
    if (!comment) {
      return res.status(404).json({ error: 'Comment not found' });
    }
    if (comment.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Not authorized to delete this comment' });
    }

    db.run('DELETE FROM comments WHERE id = ?', [id], (err) => {
      if (err) {
        return res.status(500).json({ error: 'Error deleting comment' });
      }
      res.json({ message: 'Comment deleted successfully' });
    });
  });
});

module.exports = router;
