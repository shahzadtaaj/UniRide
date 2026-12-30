const router = require('express').Router();
const { User } = require('../models');
const { ah, badRequest, requireFields } = require('../utils/http');
const { requireAuth, requireVerified, requireActive } = require('../middleware/auth');
const { upload, savePrivate, savePublic, deletePrivate } = require('../middleware/upload');
const audit = require('../services/audit');
const { emitToAdmins } = require('../services/notify');

router.use(requireAuth, requireVerified, requireActive);

// FR-1.5 / UC-01 A1: driver application (licence + vehicle) -> Pending Admin Approval
router.post(
  '/apply',
  upload.fields([{ name: 'licence', maxCount: 1 }, { name: 'vehiclePhoto', maxCount: 1 }]),
  ah(async (req, res) => {
    requireFields(req.body, ['licenceNumber', 'make', 'model', 'plate', 'seats']);
    const seats = Number(req.body.seats);
    if (!Number.isInteger(seats) || seats < 1 || seats > 6) throw badRequest('Seats must be between 1 and 6');

    const user = await User.findById(req.user._id).select('+driver.licenceDoc +phoneEnc');
    if (user.driverStatus === 'approved') throw badRequest('You are already an approved driver');
    const licence = req.files?.licence?.[0];
    if (!licence && !user.driver?.licenceDoc) throw badRequest('Please upload a photo of your driving licence');

    const plate = String(req.body.plate).trim().toUpperCase();
    const plateTaken = await User.exists({ _id: { $ne: user._id }, 'driver.vehicle.plate': plate, driverStatus: { $in: ['pending', 'approved'] } });
    if (plateTaken) throw badRequest('This vehicle plate is already registered by another driver');

    let licenceDoc = user.driver?.licenceDoc;
    if (licence) {
      await deletePrivate(licenceDoc);
      licenceDoc = await savePrivate(licence);
    }
    const vehiclePhoto = req.files?.vehiclePhoto?.[0];
    user.driver = {
      licenceNumber: String(req.body.licenceNumber).trim(),
      licenceDoc,
      vehicle: {
        make: req.body.make.trim(),
        model: req.body.model.trim(),
        color: (req.body.color || '').trim(),
        plate,
        seats,
        photoUrl: vehiclePhoto ? await savePublic(vehiclePhoto) : user.driver?.vehicle?.photoUrl,
      },
    };
    user.driverStatus = 'pending';
    user.driverRejectReason = undefined;
    await user.save();
    await audit('driver.applied', { actor: user._id, target: user._id, targetType: 'User', req });
    emitToAdmins('driver:pending', { userId: user._id, name: user.name });
    res.json({ user: user.toSelf(), message: 'Application submitted. An admin will review it shortly.' });
  })
);

module.exports = router;
