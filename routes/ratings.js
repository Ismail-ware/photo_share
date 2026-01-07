const express = require('express');
const router = express.Router();
const db = require('../database');
const { authenticateToken } = require('../middleware/auth');

// Rate a photo
router.post('/', authenticateToken, (req, res) => {
  const { photoId, rating } = req.body;

  if (!photoId || !rating) {
    return res.status(400).json({ error: 'Photo ID and rating required' });
  }

  if (rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Rating must be between 1 and 5' });
  }

  // Check if photo exists
  db.get('SELECT id FROM photos WHERE id = ?', [photoId], (err, photo) => {
    if (err) {
      return res.status(500).json({ error: 'Error checking photo' });
    }
    if (!photo) {
      return res.status(404).json({ error: 'Photo not found' });
    }

    // Check if user already rated this photo
    db.get(
      'SELECT id FROM ratings WHERE photo_id = ? AND user_id = ?',
      [photoId, req.user.id],
      (err, existingRating) => {
        if (err) {
          return res.status(500).json({ error: 'Error checking rating' });
        }

        if (existingRating) {
          // Update existing rating
          db.run(
            'UPDATE ratings SET rating = ? WHERE photo_id = ? AND user_id = ?',
            [rating, photoId, req.user.id],
            (err) => {
              if (err) {
                return res.status(500).json({ error: 'Error updating rating' });
              }
              res.json({ message: 'Rating updated successfully' });
            }
          );
        } else {
          // Insert new rating
          db.run(
            'INSERT INTO ratings (photo_id, user_id, rating) VALUES (?, ?, ?)',
            [photoId, req.user.id, rating],
            function(err) {
              if (err) {
                return res.status(500).json({ error: 'Error adding rating' });
              }
              res.status(201).json({
                message: 'Rating added successfully',
                ratingId: this.lastID
              });
            }
          );
        }
      }
    );
  });
});

// Get rating for a photo by current user
router.get('/:photoId/user', authenticateToken, (req, res) => {
  const { photoId } = req.params;

  db.get(
    'SELECT rating FROM ratings WHERE photo_id = ? AND user_id = ?',
    [photoId, req.user.id],
    (err, rating) => {
      if (err) {
        return res.status(500).json({ error: 'Error fetching rating' });
      }
      res.json(rating || { rating: null });
    }
  );
});

// Get all ratings for a photo
router.get('/:photoId', authenticateToken, (req, res) => {
  const { photoId } = req.params;

  db.all(
    `SELECT AVG(rating) as average, COUNT(*) as count,
            SUM(CASE WHEN rating = 5 THEN 1 ELSE 0 END) as five_star,
            SUM(CASE WHEN rating = 4 THEN 1 ELSE 0 END) as four_star,
            SUM(CASE WHEN rating = 3 THEN 1 ELSE 0 END) as three_star,
            SUM(CASE WHEN rating = 2 THEN 1 ELSE 0 END) as two_star,
            SUM(CASE WHEN rating = 1 THEN 1 ELSE 0 END) as one_star
     FROM ratings WHERE photo_id = ?`,
    [photoId],
    (err, result) => {
      if (err) {
        return res.status(500).json({ error: 'Error fetching ratings' });
      }
      res.json(result[0]);
    }
  );
});

module.exports = router;
