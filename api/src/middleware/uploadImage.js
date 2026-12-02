import { fail } from './httpErrors.js';

export function createUploadOnePhoto(photoUpload) {
  return (request, response, next) => {
    photoUpload.single('photo')(request, response, error => {
      if (error) {
        return fail(
          response,
          error.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
          error.code === 'LIMIT_FILE_SIZE' ? 'Photo must be 10 MB or smaller.' : 'Choose a valid image to upload.'
        );
      }
      next();
    });
  };
}
