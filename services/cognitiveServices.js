const { ComputerVisionClient } = require('@azure/cognitiveservices-computervision');
const { ApiKeyCredentials } = require('@azure/ms-rest-js');
const fs = require('fs');

// Check if AI features are enabled
const AI_ENABLED = process.env.ENABLE_AI_FEATURES === 'true';
const AZURE_KEY = process.env.AZURE_VISION_KEY;
const AZURE_ENDPOINT = process.env.AZURE_VISION_ENDPOINT;

let visionClient = null;

// Initialize Azure Computer Vision client if credentials are provided
if (AI_ENABLED && AZURE_KEY && AZURE_ENDPOINT) {
  try {
    const credentials = new ApiKeyCredentials({ inHeader: { 'Ocp-Apim-Subscription-Key': AZURE_KEY } });
    visionClient = new ComputerVisionClient(credentials, AZURE_ENDPOINT);
    console.log('✅ Azure Computer Vision initialized');
  } catch (error) {
    console.error('⚠️  Failed to initialize Azure Computer Vision:', error.message);
  }
}

/**
 * Analyze image for tags and face detection
 * @param {string} imagePath - Path to the image file
 * @returns {Promise<Object>} Analysis results with tags and faces
 */
async function analyzeImage(imagePath) {
  // If AI is not enabled, return empty results
  if (!AI_ENABLED || !visionClient) {
    console.log('ℹ️  AI features disabled - skipping image analysis');
    return {
      tags: [],
      faces: [],
      description: null,
      success: false,
      message: 'AI features not enabled'
    };
  }

  try {
    // Read image file
    const imageStream = fs.createReadStream(imagePath);

    // Analyze image with Azure Computer Vision
    const features = ['Tags', 'Faces', 'Description', 'Categories', 'Color'];
    const analysis = await visionClient.analyzeImageInStream(imageStream, { visualFeatures: features });

    // Extract tags with confidence > 0.7
    const tags = analysis.tags
      .filter(tag => tag.confidence > 0.7)
      .map(tag => ({
        name: tag.name,
        confidence: tag.confidence
      }))
      .slice(0, 10); // Limit to top 10 tags

    // Extract face information
    const faces = analysis.faces.map(face => ({
      age: face.age,
      gender: face.gender,
      location: face.faceRectangle
    }));

    // Get description
    const description = analysis.description?.captions?.[0]?.text || null;

    // Get dominant colors
    const colors = {
      dominant: analysis.color?.dominantColorForeground,
      background: analysis.color?.dominantColorBackground,
      accent: analysis.color?.accentColor
    };

    console.log(`✅ Image analyzed: ${tags.length} tags, ${faces.length} faces detected`);

    return {
      tags,
      faces,
      faceCount: faces.length,
      description,
      colors,
      categories: analysis.categories,
      success: true,
      message: 'Image analyzed successfully'
    };

  } catch (error) {
    console.error('❌ Error analyzing image:', error.message);
    return {
      tags: [],
      faces: [],
      description: null,
      success: false,
      message: error.message
    };
  }
}

/**
 * Extract text from image (OCR)
 * @param {string} imagePath - Path to the image file
 * @returns {Promise<string[]>} Extracted text lines
 */
async function extractText(imagePath) {
  if (!AI_ENABLED || !visionClient) {
    return [];
  }

  try {
    const imageStream = fs.createReadStream(imagePath);
    const result = await visionClient.recognizePrintedTextInStream(true, imageStream);
    
    const textLines = [];
    if (result.regions) {
      result.regions.forEach(region => {
        region.lines.forEach(line => {
          const lineText = line.words.map(word => word.text).join(' ');
          textLines.push(lineText);
        });
      });
    }

    return textLines;
  } catch (error) {
    console.error('Error extracting text:', error.message);
    return [];
  }
}

/**
 * Detect if image contains inappropriate content
 * @param {string} imagePath - Path to the image file
 * @returns {Promise<Object>} Moderation results
 */
async function moderateImage(imagePath) {
  if (!AI_ENABLED || !visionClient) {
    return { isAdult: false, isRacy: false, isGory: false };
  }

  try {
    const imageStream = fs.createReadStream(imagePath);
    const result = await visionClient.analyzeImageInStream(imageStream, { 
      visualFeatures: ['Adult'] 
    });

    return {
      isAdult: result.adult?.isAdultContent || false,
      isRacy: result.adult?.isRacyContent || false,
      isGory: result.adult?.isGoryContent || false,
      adultScore: result.adult?.adultScore || 0,
      racyScore: result.adult?.racyScore || 0
    };
  } catch (error) {
    console.error('Error moderating image:', error.message);
    return { isAdult: false, isRacy: false, isGory: false };
  }
}

module.exports = {
  analyzeImage,
  extractText,
  moderateImage,
  isEnabled: AI_ENABLED && visionClient !== null
};
